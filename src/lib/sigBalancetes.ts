import type { Balancete } from '../types/balancete.types';
import { acharResumo, lerLinhasBalancete, percentualApos, valor } from './balancete';

/** Origem do SIG+: só mensagens daqui são aceitas na tela /importar-sig */
export const SIG_ORIGEM = 'https://web.manserv.com.br';

/** O que o script public/sig-balancetes.js manda do SIG+ */
export interface UtSig {
  codigo: string;
  nome: string;
  /** Texto do botão "Contas:" do SIG+, ex.: "Novo Plano 2026" */
  plano?: string;
  /** Tabela do "Copiar": cabeçalho e linhas, com os números como texto (677.048,57 · 18,3%) */
  linhas?: string[][];
  erro?: string;
}

export interface DadosSig {
  versao: number;
  /** AAAA-MM, do filtro do SIG+ */
  periodo: string;
  geradoEm: string;
  uts: UtSig[];
}

export type MensagemSig =
  | { fonte: 'sig-balancetes'; tipo: 'progresso'; feito: number; total: number; ut: string; periodo: string }
  | { fonte: 'sig-balancetes'; tipo: 'dados'; dados: DadosSig }
  | { fonte: 'sig-balancetes'; tipo: 'erro'; mensagem: string };

export function ehDadosSig(d: unknown): d is DadosSig {
  const x = d as DadosSig | null;
  return !!x && typeof x === 'object' && typeof x.periodo === 'string' && Array.isArray(x.uts);
}

/** Uma UT pronta para conferir e publicar */
export interface BalanceteSig {
  codigo: string;
  nome: string;
  balancete: Balancete | null;
  erro: string | null;
  /** Receita líquida, margem e %MB do mês (real) */
  recLiq: number | null;
  mb: number | null;
  pctMB: number | null;
  /** Sem receita no mês ou margem de -100%: o SIG+ pode ainda estar calculando */
  incompleto: boolean;
}

export function lerBalancetesSig(dados: DadosSig): BalanceteSig[] {
  return dados.uts.map((u) => {
    const base = { codigo: u.codigo, nome: u.nome, recLiq: null, mb: null, pctMB: null, incompleto: false };
    if (u.erro || !u.linhas) return { ...base, balancete: null, erro: u.erro ?? 'O SIG+ não mandou o balancete.' };
    try {
      const lido = lerLinhasBalancete(u.linhas, `SIG+ ${dados.periodo} ${u.codigo}`);
      if (!lido) return { ...base, balancete: null, erro: 'A tabela do SIG+ veio sem a coluna "Descrição da Conta".' };
      const linhas = lido.balancete.linhas;
      const rl = acharResumo(linhas, 'total receitas liquidas');
      const mbLinha = acharResumo(linhas, 'total margem bruta - com');
      const pct = percentualApos(linhas, mbLinha);
      const recLiq = rl ? valor(rl, 'realMes') : null;
      const mb = mbLinha ? valor(mbLinha, 'realMes') : null;
      const pctMB = pct ? valor(pct, 'realMes') : recLiq && mb !== null ? (mb / recLiq) * 100 : null;
      const incompleto = recLiq === null || Math.abs(recLiq) < 1 || (pctMB !== null && pctMB <= -99.9);
      const planoAntigo = !!u.plano && !/novo plano/i.test(u.plano);
      return {
        ...base,
        balancete: lido.balancete,
        erro: planoAntigo ? `O SIG+ está no plano de contas "${u.plano}". Troque para o Novo Plano e puxe de novo.` : null,
        recLiq,
        mb,
        pctMB,
        incompleto,
      };
    } catch (err) {
      return { ...base, balancete: null, erro: err instanceof Error ? err.message : 'Não consegui ler o balancete.' };
    }
  });
}

/**
 * Atalho para a barra de favoritos. Abre esta tela já de cara (o navegador só
 * deixa abrir janela no clique) e carrega o script que lê os balancetes no SIG+.
 */
export function codigoAtalho(origem: string): string {
  const codigo =
    "(function(){if(!/manserv\\.com\\.br$/.test(location.hostname)){alert('Abra o SIG+ (web.manserv.com.br), entre com seu login e clique no atalho de novo.');return}" +
    `window.__sigJanela=window.open('${origem}/importar-sig','importar-sig');` +
    `var s=document.createElement('script');s.src='${origem}/sig-balancetes.js?t='+Date.now();document.body.appendChild(s)})()`;
  return 'javascript:' + encodeURI(codigo);
}
