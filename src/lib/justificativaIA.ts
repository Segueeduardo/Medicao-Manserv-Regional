import type { ContaArvore, LinhaBalancete } from '../types/balancete.types';
import type { MesPublicado, ValoresUT } from '../types/fechamento.types';
import { grupoDaConta, valor, variacao } from './balancete';
import { rotuloMes } from './fechamento';

/**
 * Dados que vão para o agente que escreve o rascunho da justificativa.
 * Montados aqui, com o que a tela já carregou; a função /api só confere
 * o login e o acesso à UT e passa isto ao modelo.
 */
export interface ContextoJustificativa {
  ut: { codigo: string; nome: string };
  mes: string;
  mesRotulo: string;
  metaMB: number | null;
  /** Linha da UT no fechamento do mês (Rec.Líq., MB e %MB) */
  fechamento: { orcado: ValoresUT; real: ValoresUT; diferenca: ValoresUT } | null;
  justificativaAtual: string;
  /** Justificativas da UT nos meses anteriores publicados, do mais recente ao mais antigo */
  historico: { mes: string; pctMBReal: number; pctMBOrcado: number; justificativa: string }[];
  /** Linhas de total do balancete (receitas, despesas, margem, %, colaboradores) */
  resumo: { descricao: string; orcMes: number; realMes: number; orcAcum: number; realAcum: number }[];
  /** Grupos de contas e a diferença real − orçado no mês */
  grupos: { codigo: string; nome: string; orcMes: number; realMes: number; difMes: number }[];
  /** Contas analíticas que mais se afastaram do orçado no mês */
  contas: { codigo: string; nome: string; grupo: string; orcMes: number; realMes: number; difMes: number; difAcum: number }[];
  /** O que o coordenador sabe da operação */
  contextoCoordenador: string;
  rascunhoAtual: string;
}

const r = (n: number) => Math.round(n);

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

  const historico = meses
    .filter((m) => m.mes < mes)
    .sort((a, b) => b.mes.localeCompare(a.mes))
    .flatMap((m) => {
      const u = m.fechamento.uts.find((x) => x.codigo === utCodigo);
      return u && u.justificativa.trim()
        ? [{ mes: rotuloMes(m.mes), pctMBReal: u.real.pctMB, pctMBOrcado: u.orcamento.pctMB, justificativa: u.justificativa.trim() }]
        : [];
    })
    .slice(0, 3);

  const resumo = linhas
    .filter((l) => l.tipo !== 'conta')
    .slice(0, 30)
    .map((l) => ({
      descricao: l.descricao,
      orcMes: r(valor(l, 'orcMes')),
      realMes: r(valor(l, 'realMes')),
      orcAcum: r(valor(l, 'orcAcum')),
      realAcum: r(valor(l, 'realAcum')),
    }));

  const grupos = arvore
    .filter((c) => c.nivel <= 1 && Math.abs(variacao(c, 'mes')) >= 1)
    .map((c) => ({ codigo: c.codigo, nome: c.nome, orcMes: r(valor(c, 'orcMes')), realMes: r(valor(c, 'realMes')), difMes: r(variacao(c, 'mes')) }));

  const contas = arvore
    .filter((c) => c.folha && Math.abs(variacao(c, 'mes')) >= 1)
    .sort((a, b) => Math.abs(variacao(b, 'mes')) - Math.abs(variacao(a, 'mes')))
    .slice(0, 15)
    .map((c) => ({
      codigo: c.codigo,
      nome: c.nome,
      grupo: grupoDaConta(c.codigo),
      orcMes: r(valor(c, 'orcMes')),
      realMes: r(valor(c, 'realMes')),
      difMes: r(variacao(c, 'mes')),
      difAcum: r(variacao(c, 'acum')),
    }));

  return {
    ut: { codigo: utCodigo, nome: args.utNome || utMes?.nome || utCodigo },
    mes,
    mesRotulo: rotuloMes(mes),
    metaMB: doMes?.metaMB ?? null,
    fechamento: utMes ? { orcado: utMes.orcamento, real: utMes.real, diferenca: utMes.diferenca } : null,
    justificativaAtual: utMes?.justificativa.trim() ?? '',
    historico,
    resumo,
    grupos,
    contas,
    contextoCoordenador: args.contextoCoordenador.trim(),
    rascunhoAtual: args.rascunhoAtual.trim(),
  };
}
