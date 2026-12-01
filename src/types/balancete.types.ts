/**
 * Balancete de uma UT em um mês: o detalhe conta a conta do Orç x Real,
 * exportado do SIG+ (Balancete > Contas: Novo Plano).
 */

/** Ordem fixa dos valores de cada linha, igual às colunas da planilha */
export const COLUNAS = ['orcMes', 'radarMes', 'realMes', 'orcAcum', 'radarAcum', 'realAcum'] as const;
export type Coluna = (typeof COLUNAS)[number];

export const COLUNA_LABEL: Record<Coluna, string> = {
  orcMes: 'Orç. mês',
  radarMes: 'Radar mês',
  realMes: 'Real mês',
  orcAcum: 'Orç. acum.',
  radarAcum: 'Radar acum.',
  realAcum: 'Real acum.',
};

/**
 * - resumo: linhas "Total ..." do topo
 * - percentual: "% S/Rec.Liq." (valor já em pontos percentuais: 18.3 = 18,3%)
 * - indicador: "** Número de Colaboradores"
 * - conta: linha do plano de contas ("3.2.1.1.1.01-SALARIOS")
 */
export type TipoLinha = 'resumo' | 'percentual' | 'indicador' | 'conta';

export interface LinhaBalancete {
  tipo: TipoLinha;
  /** Texto original da coluna "Descrição da Conta" */
  descricao: string;
  /** Código da conta (só em tipo "conta"), ex.: 3.2.1.1.1.01 */
  codigo: string;
  /** Descrição sem o código */
  nome: string;
  /** Valores na ordem de COLUNAS; null quando a célula está vazia */
  v: (number | null)[];
}

/** O que fica salvo no Supabase (coluna payload) */
export interface Balancete {
  tipo: 'balancete';
  versao: 1;
  /** Nome do arquivo importado, para referência */
  arquivo: string;
  linhas: LinhaBalancete[];
}

/** Uma linha da tabela balancete_ut */
export interface BalanceteUT {
  utCodigo: string;
  utNome: string;
  mes: string;
  atualizadoEm: string;
  balancete: Balancete;
}

/** Conta já posicionada na árvore (calculado na leitura) */
export interface ContaArvore extends LinhaBalancete {
  /** Profundidade na árvore, 0 = grupo de topo (3.1.1, 3.2.1...) */
  nivel: number;
  /** Conta analítica: não tem subcontas */
  folha: boolean;
  /** Código do pai direto, '' no topo */
  pai: string;
}
