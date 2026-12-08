import type { ContaArvore, LinhaBalancete } from '../types/balancete.types';
import { META_MB_PADRAO, type MesPublicado } from '../types/fechamento.types';
import { acharResumo, valor, variacao } from './balancete';
import { rotuloMes } from './fechamento';

/**
 * Dados que vão para o agente que escreve o rascunho da justificativa.
 * Só o balancete do mês (e a meta do fechamento): o agente escreve no
 * prompt padrão de análise de UTs, sem olhar justificativas anteriores.
 * Os números já vão calculados e escritos por extenso, para o modelo
 * copiar em vez de fazer contas.
 */
export interface ContextoJustificativa {
  ut: { codigo: string; nome: string };
  mes: string;
  mesRotulo: string;
  /** Faturamento, custo, margem e meta do mês; null se faltarem os totais */
  resultado: {
    faturamento: { real: string; orcado: string; comparacao: string };
    custoTotal: { real: string; orcado: string; comparacao: string };
    margem: { real: string; percentualReal: string; orcada: string; percentualOrcado: string; situacao: string };
    meta: { percentual: string; valor: string; situacao: string };
    orcamento: { situacao: string };
  } | null;
  /** Contas que mais se afastaram do orçado no mês, da maior diferença para a menor */
  impactos: { conta: string; tipo: 'receita' | 'custo'; orcado: string; real: string; leitura: string }[];
  /** O que o coordenador sabe da operação */
  contextoCoordenador: string;
  rascunhoAtual: string;
}

const num = (n: number, casas: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: casas });

/** R$ 1,275 milhão · R$ 84,3 mil · R$ 850 */
export function reaisPorExtenso(n: number): string {
  const sinal = n < 0 ? '-' : '';
  const a = Math.abs(n);
  const mil = Math.round(a / 100) / 10;
  if (mil >= 1000) {
    const mi = Math.round(a / 1000) / 1000;
    return `${sinal}R$ ${num(mi, 3)} ${mi < 2 ? 'milhão' : 'milhões'}`;
  }
  if (a >= 1000) return `${sinal}R$ ${num(mil, 1)} mil`;
  return `${sinal}R$ ${num(Math.round(a), 0)}`;
}

const pct = (n: number) => `${n.toLocaleString('pt-BR', { minimumFractionDigits: 1, maximumFractionDigits: 1 })}%`;

const comparar = (dif: number) =>
  Math.abs(dif) < 500 ? 'praticamente igual ao orçamento' : `${reaisPorExtenso(Math.abs(dif))} ${dif > 0 ? 'acima' : 'abaixo'} do orçamento`;

/** Como a diferença de uma conta pesa no resultado, em palavras simples */
function lerConta(tipo: 'receita' | 'custo', orc: number, real: number, dif: number): string {
  const d = reaisPorExtenso(Math.abs(dif));
  if (tipo === 'receita') {
    if (orc > 0 && Math.abs(real) < 1) return `estava previsto faturar ${reaisPorExtenso(orc)} e não houve faturamento no mês (piorou a margem)`;
    if (Math.abs(orc) < 1) return `receita de ${reaisPorExtenso(real)} sem previsão no orçamento (${real > 0 ? 'melhorou' : 'piorou'} a margem)`;
    return dif > 0 ? `receita ${d} acima do orçamento (melhorou a margem)` : `receita ${d} abaixo do orçamento (piorou a margem)`;
  }
  if (Math.abs(orc) < 1) return `gasto de ${reaisPorExtenso(-real)} sem previsão no orçamento (piorou a margem)`;
  if (Math.abs(real) < 1) return `custo previsto de ${reaisPorExtenso(-orc)} sem lançamento no mês (melhorou a margem; pode ser custo ainda não lançado)`;
  return dif < 0 ? `gasto ${d} acima do orçamento (piorou a margem)` : `gasto ${d} abaixo do orçamento, economia (melhorou a margem)`;
}

export function montarContexto(args: {
  utCodigo: string;
  utNome: string;
  mes: string;
  meses: MesPublicado[];
  linhas: LinhaBalancete[];
  arvore: ContaArvore[];
  contextoCoordenador: string;
  rascunhoAtual: string;
}): ContextoJustificativa {
  const { utCodigo, mes, meses, linhas, arvore } = args;
  const doMes = meses.find((m) => m.mes === mes)?.fechamento;
  const utMes = doMes?.uts.find((u) => u.codigo === utCodigo);
  const metaMB = doMes?.metaMB ?? META_MB_PADRAO;

  // Totais do balancete; sem as linhas de total, a linha da UT no fechamento
  const rl = acharResumo(linhas, 'total receitas liquidas');
  const mb = acharResumo(linhas, 'total margem bruta - com');
  const fat = rl ? { real: valor(rl, 'realMes'), orc: valor(rl, 'orcMes') } : utMes ? { real: utMes.real.recLiq, orc: utMes.orcamento.recLiq } : null;
  const mar = mb ? { real: valor(mb, 'realMes'), orc: valor(mb, 'orcMes') } : utMes ? { real: utMes.real.mb, orc: utMes.orcamento.mb } : null;

  let resultado: ContextoJustificativa['resultado'] = null;
  if (fat && mar) {
    // Custo = tudo o que separa o faturamento da margem, para os três números fecharem
    const custo = { real: fat.real - mar.real, orc: fat.orc - mar.orc };
    const pctReal = fat.real ? (mar.real / fat.real) * 100 : 0;
    const pctOrc = fat.orc ? (mar.orc / fat.orc) * 100 : 0;
    const metaValor = (fat.real * metaMB) / 100;
    const faltaMeta = mar.real - metaValor;
    const faltaOrc = mar.real - mar.orc;
    resultado = {
      faturamento: { real: reaisPorExtenso(fat.real), orcado: reaisPorExtenso(fat.orc), comparacao: comparar(fat.real - fat.orc) },
      custoTotal: { real: reaisPorExtenso(custo.real), orcado: reaisPorExtenso(custo.orc), comparacao: comparar(custo.real - custo.orc) },
      margem: {
        real: reaisPorExtenso(mar.real),
        percentualReal: pct(pctReal),
        orcada: reaisPorExtenso(mar.orc),
        percentualOrcado: pct(pctOrc),
        situacao: mar.real < 0 ? `prejuízo de ${reaisPorExtenso(-mar.real)}` : `lucro de ${reaisPorExtenso(mar.real)}`,
      },
      meta: {
        percentual: `${num(metaMB, 1)}%`,
        valor: reaisPorExtenso(metaValor),
        situacao: faltaMeta < 0 ? `faltaram ${reaisPorExtenso(-faltaMeta)} para atingir a meta` : `a margem superou a meta em ${reaisPorExtenso(faltaMeta)}`,
      },
      orcamento: {
        situacao: faltaOrc < 0 ? `faltaram ${reaisPorExtenso(-faltaOrc)} para atingir a margem orçada` : `a margem superou a orçada em ${reaisPorExtenso(faltaOrc)}`,
      },
    };
  }

  const impactos = arvore
    .filter((c) => c.folha && Math.abs(variacao(c, 'mes')) >= 1)
    .sort((a, b) => Math.abs(variacao(b, 'mes')) - Math.abs(variacao(a, 'mes')))
    .slice(0, 12)
    .map((c) => {
      const tipo: 'receita' | 'custo' = c.codigo.startsWith('3.1') ? 'receita' : 'custo';
      const orc = valor(c, 'orcMes');
      const real = valor(c, 'realMes');
      // No balancete as despesas são negativas; para o leitor, custo é valor positivo
      const mostrar = (n: number) => reaisPorExtenso(tipo === 'custo' ? -n : n);
      return { conta: c.nome || c.descricao, tipo, orcado: mostrar(orc), real: mostrar(real), leitura: lerConta(tipo, orc, real, variacao(c, 'mes')) };
    });

  return {
    ut: { codigo: utCodigo, nome: args.utNome || utMes?.nome || utCodigo },
    mes,
    mesRotulo: rotuloMes(mes),
    resultado,
    impactos,
    contextoCoordenador: args.contextoCoordenador.trim(),
    rascunhoAtual: args.rascunhoAtual.trim(),
  };
}
