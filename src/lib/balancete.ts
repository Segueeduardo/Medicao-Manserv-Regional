import * as XLSX from 'xlsx';
import type { Balancete, BalanceteUT, Coluna, ContaArvore, LinhaBalancete, TipoLinha } from '../types/balancete.types';
import { COLUNAS } from '../types/balancete.types';

const norm = (v: unknown) =>
  String(v ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();

function num(v: unknown): number | null {
  if (typeof v === 'number') return Number.isFinite(v) ? v : null;
  if (typeof v === 'string') {
    let s = v.trim().replace('%', '');
    if (!s) return null;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    const n = Number(s);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

/** Código de UT no formato do SIG+, ex.: 9.02.0384.020 */
export const RE_CODIGO_UT = /\b\d\.\d{2}\.\d{4}\.\d{3}\b/;

/** "3.2.1.1.1.01-SALARIOS" → { codigo, nome } */
function separarConta(descricao: string): { codigo: string; nome: string } | null {
  const m = descricao.match(/^\s*(\d+(?:\.\d+)+)\s*-\s*(.*)$/s);
  return m ? { codigo: m[1], nome: m[2].trim() } : null;
}

/** Qual coluna de valor um cabeçalho representa */
function colunaDoCabecalho(cab: unknown): Coluna | null {
  const c = norm(cab);
  const acum = /acum/.test(c);
  const mes = /\bmes\b/.test(c);
  if (!acum && !mes) return null;
  if (/^orc/.test(c)) return acum ? 'orcAcum' : 'orcMes';
  if (/^radar/.test(c)) return acum ? 'radarAcum' : 'radarMes';
  if (/^real/.test(c)) return acum ? 'realAcum' : 'realMes';
  return null;
}

export interface BalanceteLido {
  balancete: Balancete;
  /** Código de UT encontrado no arquivo (nome ou células acima do cabeçalho) */
  utDetectada: string | null;
  contas: number;
}

/** Lê a planilha exportada do SIG+ (aba com a coluna "Descrição da Conta") */
export function parseBalancete(wb: XLSX.WorkBook, arquivo: string): BalanceteLido {
  for (const nomeAba of wb.SheetNames) {
    const linhas = XLSX.utils.sheet_to_json<unknown[]>(wb.Sheets[nomeAba], { header: 1, defval: null, raw: true });
    const lido = lerLinhasBalancete(linhas, arquivo);
    if (lido) return lido;
  }
  throw new Error('Não encontrei a coluna "Descrição da Conta". Confira se é o balancete exportado do SIG+.');
}

/**
 * Lê as linhas de um balancete (da planilha ou da tabela que o SIG+ manda
 * para o "Copiar"). Devolve null se não houver a coluna "Descrição da Conta".
 */
export function lerLinhasBalancete(linhas: unknown[][], arquivo: string): BalanceteLido | null {
  const iCab = linhas.findIndex((l) => Array.isArray(l) && l.some((c) => norm(c) === 'descricao da conta'));
  if (iCab < 0) return null;

  const cab = linhas[iCab];
  const cDesc = cab.findIndex((c) => norm(c) === 'descricao da conta');
  const posicao: Partial<Record<Coluna, number>> = {};
  cab.forEach((c, i) => {
    const col = colunaDoCabecalho(c);
    if (col && posicao[col] === undefined) posicao[col] = i;
  });
  if (posicao.orcMes === undefined || posicao.realMes === undefined) {
    throw new Error('Achei a coluna "Descrição da Conta", mas não as colunas "Orç.Mês" e "Real Mês".');
  }

  const resultado: LinhaBalancete[] = [];
  for (const l of linhas.slice(iCab + 1)) {
    if (!Array.isArray(l)) continue;
    const descricao = String(l[cDesc] ?? '').replace(/\s+$/, '');
    if (!descricao.trim()) continue;
    const celulas = COLUNAS.map((c) => (posicao[c] === undefined ? null : l[posicao[c]!]));
    const bruto = celulas.map(num);
    if (bruto.every((x) => x === null)) continue;

    const texto = descricao.trim();
    const conta = separarConta(texto);
    let tipo: TipoLinha;
    if (conta) tipo = 'conta';
    else if (texto.startsWith('%')) tipo = 'percentual';
    else if (texto.startsWith('*')) tipo = 'indicador';
    else tipo = 'resumo';

    // Percentuais vêm como fração (0,183), em pontos (18,3) ou como texto ("18,3%",
    // já em pontos): guarda sempre em pontos
    const v = tipo === 'percentual'
      ? bruto.map((x, i) => {
          if (x === null) return null;
          if (typeof celulas[i] === 'string' && celulas[i].trim().endsWith('%')) return x;
          return Math.abs(x) <= 1.5 ? x * 100 : x;
        })
      : bruto;

    resultado.push({
      tipo,
      descricao: texto,
      codigo: conta?.codigo ?? '',
      nome: conta?.nome ?? texto.replace(/^\*+\s*/, ''),
      v,
    });
  }

  const contas = resultado.filter((r) => r.tipo === 'conta').length;
  if (contas === 0) throw new Error('A planilha não tem linhas do plano de contas (ex.: "3.1.1-RECEITA BRUTA").');

  const topo = linhas.slice(0, iCab).flat().map((c) => String(c ?? '')).join(' ');
  const utDetectada = arquivo.match(RE_CODIGO_UT)?.[0] ?? topo.match(RE_CODIGO_UT)?.[0] ?? null;

  return {
    balancete: { tipo: 'balancete', versao: 1, arquivo, linhas: resultado },
    utDetectada,
    contas,
  };
}

export function isBalancete(p: unknown): p is Balancete {
  const b = p as Balancete | null;
  return !!b && typeof b === 'object' && b.tipo === 'balancete' && Array.isArray(b.linhas);
}

/* ────────── Leitura ────────── */

export const valor = (l: LinhaBalancete, c: Coluna): number => l.v[COLUNAS.indexOf(c)] ?? 0;

/**
 * Monta a árvore pela ordem das linhas: cada conta é filha da última conta
 * cujo código é prefixo do seu (3.2.1 → 3.2.1.1 → 3.2.1.1.1 → 3.2.1.1.1.01).
 * Pela ordem, e não pelo número de segmentos, porque o plano tem casos como
 * 8.3.1.2.2 → 8.3.1.2.21.
 */
export function montarArvore(linhas: LinhaBalancete[]): ContaArvore[] {
  const contas = linhas.filter((l) => l.tipo === 'conta');
  const pilha: string[] = [];
  return contas.map((c, i) => {
    while (pilha.length && !c.codigo.startsWith(pilha[pilha.length - 1])) pilha.pop();
    const pai = pilha[pilha.length - 1] ?? '';
    const nivel = pilha.length;
    pilha.push(c.codigo);
    const prox = contas[i + 1];
    const folha = !prox || !(prox.codigo.startsWith(c.codigo) && prox.codigo.length > c.codigo.length);
    return { ...c, nivel, folha, pai };
  });
}

/** Linha de resumo pelo começo da descrição ("total receitas liquidas") */
export function acharResumo(linhas: LinhaBalancete[], inicio: string): LinhaBalancete | undefined {
  const alvo = norm(inicio);
  return linhas.find((l) => l.tipo !== 'conta' && norm(l.descricao).startsWith(alvo));
}

/** Percentual logo abaixo de uma linha de resumo ("% S/Rec.Liq.") */
export function percentualApos(linhas: LinhaBalancete[], base: LinhaBalancete | undefined, inicio = '% s/rec.liq'): LinhaBalancete | undefined {
  if (!base) return undefined;
  const i = linhas.indexOf(base);
  for (const l of linhas.slice(i + 1, i + 4)) {
    if (l.tipo !== 'percentual') break;
    if (norm(l.descricao).startsWith(inicio)) return l;
  }
  return undefined;
}

/**
 * Variação contra o radar (a previsão atualizada do SIG+). Receitas são
 * positivas e despesas negativas no balancete, então Real − Radar positivo
 * sempre ajuda a margem e negativo pesa.
 */
export const variacao = (l: LinhaBalancete, periodo: 'mes' | 'acum') =>
  periodo === 'mes' ? valor(l, 'realMes') - valor(l, 'radarMes') : valor(l, 'realAcum') - valor(l, 'radarAcum');

/** O balancete trouxe a coluna (o Radar pode faltar em arquivos sem essa coluna) */
export const temColuna = (linhas: LinhaBalancete[], c: Coluna) => linhas.some((l) => l.v[COLUNAS.indexOf(c)] !== null);

/** Grupo de topo da conta para exibição ("3.1" receitas, "3.2" custos...) */
export function grupoDaConta(codigo: string): string {
  if (codigo.startsWith('3.1')) return 'Receita';
  if (codigo.startsWith('3.2.1')) return 'Pessoal';
  if (codigo.startsWith('3.2')) return 'Operacional';
  if (codigo.startsWith('3.3')) return 'Administrativo';
  if (codigo.startsWith('3.4')) return 'Financeiro';
  if (codigo.startsWith('3.5')) return 'Não operacional';
  if (codigo.startsWith('8.')) return 'Encargos e PLR';
  return 'Outros';
}

export function lerLinhaTabela(row: {
  ut_codigo: string; ut_nome: string; mes: string; updated_at: string; payload: unknown;
}): BalanceteUT | null {
  if (!isBalancete(row.payload)) return null;
  return {
    utCodigo: row.ut_codigo,
    utNome: row.ut_nome,
    mes: row.mes,
    atualizadoEm: row.updated_at,
    balancete: row.payload,
  };
}
