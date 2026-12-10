import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ChevronRight, CloudDownload, FileSpreadsheet, Loader2, Search, X, Upload, Trash2, TrendingUp, TrendingDown,
  ChevronsDownUp, ChevronsUpDown,
} from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useFechamento } from '../context/FechamentoContext';
import { useAuth } from '../context/AuthContext';
import { FiltroCoordenador, useCoordenadorFiltro } from '../context/CoordenadorFiltroContext';
import type { BalanceteUT, Coluna, ContaArvore, LinhaBalancete } from '../types/balancete.types';
import {
  acharResumo, grupoDaConta, lerLinhaTabela, montarArvore, percentualApos, temColuna, valor, variacao,
} from '../lib/balancete';
import { fmtMoeda, fmtPct, fmtPP, rotuloMes, rotuloMesCurto } from '../lib/fechamento';
import ImportarBalancete from '../components/balancete/ImportarBalancete';
import RascunhoJustificativa from '../components/balancete/RascunhoJustificativa';

type Periodo = 'mes' | 'acum';

interface ItemIndice {
  utCodigo: string;
  utNome: string;
  mes: string;
  atualizadoEm: string;
}

const COLS: Record<Periodo, { orc: Coluna; radar: Coluna; real: Coluna }> = {
  mes: { orc: 'orcMes', radar: 'radarMes', real: 'realMes' },
  acum: { orc: 'orcAcum', radar: 'radarAcum', real: 'realAcum' },
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();
const fmtNum = (n: number) => n.toLocaleString('pt-BR', { maximumFractionDigits: 0 });
const sinal = (n: number) => `${n > 0 ? '+' : ''}${fmtNum(n)}`;
const corVar = (n: number) =>
  Math.abs(n) < 0.5 ? 'text-muted-foreground' : n > 0 ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400';

/** Real − Radar em % do radar (null quando o radar estava zerado) */
const varPct = (dif: number, radar: number) => (Math.abs(radar) < 0.5 ? null : (dif / Math.abs(radar)) * 100);

/* ────────── Indicadores do topo ────────── */

const Indicador: React.FC<{ titulo: string; real: string; radar: string; dif: string; favoravel: boolean | null }> = ({
  titulo, real, radar, dif, favoravel,
}) => (
  <div>
    <p className="text-sm text-white/60">{titulo}</p>
    <p className="mt-1 text-2xl md:text-3xl font-bold tracking-tight tabular-nums">{real}</p>
    <p className="mt-1 text-xs text-white/60 tabular-nums">
      Radar {radar},{' '}
      <span className={`font-semibold whitespace-nowrap ${favoravel === null ? 'text-white' : favoravel ? 'text-emerald-300' : 'text-red-300'}`}>
        {dif}
      </span>
    </p>
  </div>
);

/* ────────── O que explica o resultado ────────── */

/**
 * Um quadro só: se a margem ficou abaixo do radar, mostra o que mais pesou;
 * se ficou acima, o que mais ajudou. Dá para ver o outro lado num clique.
 */
const Analise: React.FC<{
  folhas: ContaArvore[];
  periodo: Periodo;
  /** Margem real − radar no período (positivo = acima do radar) */
  difMargem: number;
  onAbrir: (c: ContaArvore) => void;
}> = ({ folhas, periodo, difMargem, onAbrir }) => {
  const foiBem = difMargem >= 0;
  const [lado, setLado] = useState<'pesou' | 'ajudou'>(foiBem ? 'ajudou' : 'pesou');
  const k = COLS[periodo];
  const ordenadas = [...folhas].sort((a, b) => variacao(a, periodo) - variacao(b, periodo));
  const pesou = ordenadas.filter((c) => variacao(c, periodo) <= -0.5).slice(0, 6);
  const ajudou = ordenadas.filter((c) => variacao(c, periodo) >= 0.5).reverse().slice(0, 6);
  const itens = lado === 'pesou' ? pesou : ajudou;
  const max = Math.max(0, ...itens.map((c) => Math.abs(variacao(c, periodo))));
  const outro = lado === 'pesou' ? ajudou : pesou;
  const quando = periodo === 'mes' ? 'no mês' : 'no acumulado';

  return (
    <section className="bg-card rounded-2xl border border-border p-5 md:p-6" aria-label="O que explica o resultado">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3 mb-5">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            {lado === 'pesou' ? (
              <TrendingDown className="w-5 h-5 text-red-600 dark:text-red-400" />
            ) : (
              <TrendingUp className="w-5 h-5 text-emerald-700 dark:text-emerald-400" />
            )}
            {lado === 'pesou' ? 'O que mais pesou no resultado' : 'O que mais ajudou o resultado'}
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            A margem ficou{' '}
            <strong className={foiBem ? 'text-emerald-700 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>
              {fmtMoeda(Math.abs(difMargem))} {foiBem ? 'acima' : 'abaixo'} do radar
            </strong>{' '}
            {quando}.
          </p>
        </div>
        {outro.length > 0 && (
          <button
            type="button"
            onClick={() => setLado(lado === 'pesou' ? 'ajudou' : 'pesou')}
            className="self-start text-xs font-semibold text-muted-foreground hover:text-foreground underline underline-offset-4 whitespace-nowrap"
          >
            {lado === 'pesou' ? `Ver o que ajudou (${outro.length})` : `Ver o que pesou (${outro.length})`}
          </button>
        )}
      </div>

      {itens.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {lado === 'pesou' ? 'Nenhuma conta abaixo do radar.' : 'Nenhuma conta acima do radar.'}
        </p>
      ) : (
        <div className="overflow-x-auto -mx-2">
          <table className="w-full min-w-[560px] text-left">
            <thead>
              <tr className="text-xs">
                <th className="px-2 pb-2 font-semibold text-muted-foreground">Conta</th>
                <th className="px-2 pb-2 font-bold text-foreground text-right w-32">Radar</th>
                <th className="px-2 pb-2 font-bold text-foreground text-right w-32">Real</th>
                <th className="px-2 pb-2 font-semibold text-muted-foreground text-right w-32">Diferença</th>
              </tr>
            </thead>
            <tbody>
              {itens.map((c) => {
                const d = variacao(c, periodo);
                const largura = max > 0 ? Math.max(4, (Math.abs(d) / max) * 100) : 0;
                return (
                  <tr key={c.codigo} onClick={() => onAbrir(c)} className="cursor-pointer hover:bg-muted transition-colors group">
                    <td className="px-2 py-2.5 border-t border-border/60 align-top">
                      <span className="text-sm font-semibold leading-snug group-hover:underline underline-offset-2">{c.nome}</span>
                      <span className="block text-xs text-muted-foreground tabular-nums mt-0.5">
                        {c.codigo} · {grupoDaConta(c.codigo)}
                      </span>
                      <span className="mt-1.5 block h-1.5 rounded-full bg-muted overflow-hidden max-w-[280px]">
                        <span
                          className={`block h-full rounded-full ${d > 0 ? 'bg-emerald-500' : 'bg-red-500'}`}
                          style={{ width: `${largura}%` }}
                        />
                      </span>
                    </td>
                    <td className="px-2 py-2.5 border-t border-border/60 align-top text-right text-base font-semibold tabular-nums whitespace-nowrap">
                      {fmtNum(valor(c, k.radar))}
                    </td>
                    <td className="px-2 py-2.5 border-t border-border/60 align-top text-right text-base font-bold tabular-nums whitespace-nowrap">
                      {fmtNum(valor(c, k.real))}
                    </td>
                    <td className={`px-2 py-2.5 border-t border-border/60 align-top text-right text-base font-bold tabular-nums whitespace-nowrap ${corVar(d)}`}>
                      {sinal(d)}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
};

/* ────────── Ponte do radar ao real por grupo ────────── */

const Ponte: React.FC<{ grupos: ContaArvore[]; periodo: Periodo; mbRadar: number; mbReal: number; onAbrir: (c: ContaArvore) => void }> = ({
  grupos, periodo, mbRadar, mbReal, onAbrir,
}) => {
  const comVar = grupos.filter((g) => Math.abs(variacao(g, periodo)) >= 0.5);
  const max = Math.max(1, ...comVar.map((g) => Math.abs(variacao(g, periodo))));
  return (
    <div className="bg-card rounded-2xl border border-border p-5">
      <h3 className="text-sm font-bold mb-1">Do radar ao real, por grupo de contas</h3>
      <p className="text-xs text-muted-foreground mb-4">
        Margem bruta do radar de <strong className="text-foreground">{fmtMoeda(mbRadar)}</strong>; cada grupo soma ou tira até chegar à real de{' '}
        <strong className="text-foreground">{fmtMoeda(mbReal)}</strong>.
      </p>
      <ul className="space-y-2">
        {comVar.map((g) => {
          const d = variacao(g, periodo);
          const w = (Math.abs(d) / max) * 50;
          return (
            <li key={g.codigo}>
              <button
                type="button"
                onClick={() => onAbrir(g)}
                className="w-full grid grid-cols-[minmax(0,1fr)_minmax(0,1.2fr)_auto] items-center gap-3 rounded-lg -mx-2 px-2 py-1 hover:bg-muted text-left"
              >
                <span className="text-sm truncate" title={g.descricao}>
                  <span className="text-muted-foreground tabular-nums mr-1.5">{g.codigo}</span>
                  {g.nome}
                </span>
                <span className="relative h-4" aria-hidden="true">
                  <span className="absolute inset-y-0 left-1/2 w-px bg-border" />
                  <span
                    className={`absolute inset-y-0.5 rounded-sm ${d > 0 ? 'bg-emerald-500' : 'bg-red-500'}`}
                    style={d > 0 ? { left: '50%', width: `${w}%` } : { right: '50%', width: `${w}%` }}
                  />
                </span>
                <span className={`text-sm font-bold tabular-nums text-right w-24 ${corVar(d)}`}>{sinal(d)}</span>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
};

/* ────────── Tabela completa ────────── */

const LinhaValores: React.FC<{ l: LinhaBalancete; periodo: Periodo; pct?: boolean }> = ({ l, periodo, pct }) => {
  const k = COLS[periodo];
  const radar = valor(l, k.radar);
  const real = valor(l, k.real);
  const d = real - radar;
  const p = varPct(d, radar);
  const f = pct ? (n: number) => fmtPct(n) : fmtNum;
  return (
    <>
      <td className="px-3 py-2 text-xs text-right tabular-nums whitespace-nowrap text-muted-foreground">{f(valor(l, k.orc))}</td>
      <td className="px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap font-semibold bg-muted/40">{f(radar)}</td>
      <td className="px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap font-bold bg-muted/40">{f(real)}</td>
      <td className={`px-3 py-2 text-sm text-right tabular-nums whitespace-nowrap font-semibold ${pct ? '' : corVar(d)}`}>
        {pct ? fmtPP(d) : sinal(d)}
      </td>
      <td className={`px-3 py-2 text-xs text-right tabular-nums whitespace-nowrap ${pct ? '' : corVar(d)}`}>
        {pct || p === null ? '' : `${p > 0 ? '+' : ''}${p.toLocaleString('pt-BR', { maximumFractionDigits: 0 })}%`}
      </td>
    </>
  );
};

const TabelaBalancete: React.FC<{
  linhas: LinhaBalancete[];
  arvore: ContaArvore[];
  periodo: Periodo;
  abertas: Set<string>;
  setAbertas: (s: Set<string>) => void;
  destaque: string | null;
}> = ({ linhas, arvore, periodo, abertas, setAbertas, destaque }) => {
  const [busca, setBusca] = useState('');
  const [ocultarZeradas, setOcultarZeradas] = useState(true);
  const k = COLS[periodo];

  const porCodigo = useMemo(() => new Map(arvore.map((c) => [c.codigo, c])), [arvore]);
  const zerada = useCallback(
    (c: ContaArvore) => [k.orc, k.radar, k.real].every((col) => Math.abs(valor(c, col)) < 0.5),
    [k]
  );

  const visiveis = useMemo(() => {
    const base = ocultarZeradas ? arvore.filter((c) => !zerada(c)) : arvore;
    const termo = semAcento(busca.trim());
    if (termo) {
      // Busca: mostra as contas encontradas e o caminho até elas
      const incluir = new Set<string>();
      for (const c of base) {
        if (!semAcento(c.descricao).includes(termo)) continue;
        let atual: ContaArvore | undefined = c;
        while (atual) {
          incluir.add(atual.codigo);
          atual = atual.pai ? porCodigo.get(atual.pai) : undefined;
        }
      }
      return base.filter((c) => incluir.has(c.codigo));
    }
    return base.filter((c) => {
      let pai = c.pai;
      while (pai) {
        if (!abertas.has(pai)) return false;
        pai = porCodigo.get(pai)?.pai ?? '';
      }
      return true;
    });
  }, [arvore, abertas, busca, ocultarZeradas, porCodigo, zerada]);

  const resumo = linhas.filter((l) => l.tipo !== 'conta');
  const alternar = (codigo: string) => {
    const s = new Set(abertas);
    if (s.has(codigo)) s.delete(codigo);
    else s.add(codigo);
    setAbertas(s);
  };
  const buscando = !!busca.trim();

  return (
    <section className="bg-card rounded-2xl border border-border overflow-hidden" aria-label="Balancete completo">
      <div className="p-5 border-b border-border flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Balancete completo</h2>
          <p className="text-sm text-muted-foreground">
            Igual ao SIG+. Clique em um grupo para abrir as contas. Diferença positiva ajuda a margem; negativa pesa.
          </p>
        </div>
        <div className="flex flex-col sm:flex-row gap-2 sm:items-center">
          <label className="flex items-center gap-2 text-sm text-muted-foreground whitespace-nowrap px-1">
            <input type="checkbox" checked={ocultarZeradas} onChange={(e) => setOcultarZeradas(e.target.checked)} className="accent-[hsl(var(--brand))]" />
            Ocultar contas zeradas
          </label>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setAbertas(new Set(arvore.filter((c) => !c.folha).map((c) => c.codigo)))}
              className="h-10 px-3 rounded-xl border border-border text-sm font-semibold hover:bg-accent flex items-center gap-1.5 whitespace-nowrap"
            >
              <ChevronsUpDown className="w-4 h-4" /> Abrir tudo
            </button>
            <button
              type="button"
              onClick={() => setAbertas(new Set())}
              className="h-10 px-3 rounded-xl border border-border text-sm font-semibold hover:bg-accent flex items-center gap-1.5 whitespace-nowrap"
            >
              <ChevronsDownUp className="w-4 h-4" /> Recolher
            </button>
          </div>
          <div className="relative w-full sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar conta ou código"
              aria-label="Buscar conta"
              className="w-full h-10 pl-9 pr-9 rounded-xl border border-input bg-background text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {busca && (
              <button type="button" onClick={() => setBusca('')} aria-label="Limpar busca" className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full text-left border-separate border-spacing-0 min-w-[860px]">
          <thead>
            <tr className="bg-muted">
              <th className="px-5 py-3 text-xs font-semibold text-muted-foreground border-b border-border">Descrição da conta</th>
              <th className="px-3 py-3 text-xs font-semibold text-muted-foreground border-b border-border text-right">Orçado</th>
              <th className="px-3 py-3 text-sm font-bold text-foreground border-b border-border text-right">Radar</th>
              <th className="px-3 py-3 text-sm font-bold text-foreground border-b border-border text-right">Real</th>
              <th className="px-3 py-3 text-xs font-semibold text-muted-foreground border-b border-border text-right">Real − Radar</th>
              <th className="px-3 py-3 text-xs font-semibold text-muted-foreground border-b border-border text-right">%</th>
            </tr>
          </thead>
          <tbody>
            {!buscando &&
              resumo.map((l, i) => (
                <tr key={`r${i}`} className={l.tipo === 'resumo' && !/ - (carteira|novos clientes)$/i.test(l.descricao) ? 'bg-muted/50' : ''}>
                  <td className={`px-5 py-2 text-sm border-b border-border/40 ${l.tipo === 'resumo' ? (/ - (carteira|novos clientes)$/i.test(l.descricao) ? 'pl-9 text-muted-foreground' : 'font-bold') : 'pl-9 text-muted-foreground'}`}>
                    {l.descricao}
                  </td>
                  <LinhaValores l={l} periodo={periodo} pct={l.tipo === 'percentual'} />
                </tr>
              ))}
            {!buscando && (
              <tr>
                <td colSpan={6} className="px-5 pt-5 pb-2 text-xs font-semibold text-muted-foreground border-b border-border">
                  Plano de contas
                </td>
              </tr>
            )}
            {visiveis.map((c) => {
              const aberta = abertas.has(c.codigo) || buscando;
              const realce = destaque === c.codigo;
              return (
                <tr
                  key={c.codigo}
                  id={`conta-${c.codigo}`}
                  onClick={c.folha || buscando ? undefined : () => alternar(c.codigo)}
                  className={`${c.folha || buscando ? '' : 'cursor-pointer hover:bg-muted'} ${realce ? 'bg-brand/15' : ''} transition-colors scroll-mt-24`}
                >
                  <td className="py-2 pr-3 text-sm border-b border-border/40" style={{ paddingLeft: `${20 + c.nivel * 18}px` }}>
                    <span className="flex items-start gap-1.5">
                      {c.folha ? (
                        <span className="w-4 shrink-0" />
                      ) : (
                        <ChevronRight className={`w-4 h-4 mt-0.5 shrink-0 text-muted-foreground transition-transform ${aberta ? 'rotate-90' : ''}`} />
                      )}
                      <span className={c.folha ? '' : c.nivel === 0 ? 'font-bold' : 'font-semibold'}>
                        <span className="text-muted-foreground tabular-nums mr-1.5 font-normal">{c.codigo}</span>
                        {c.nome}
                      </span>
                    </span>
                  </td>
                  <LinhaValores l={c} periodo={periodo} />
                </tr>
              );
            })}
            {visiveis.length === 0 && (
              <tr>
                <td colSpan={6} className="p-8 text-center text-sm text-muted-foreground">Nenhuma conta encontrada.</td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
};

/* ────────── Página ────────── */

const Balancete = () => {
  const { meses } = useFechamento();
  const [params, setParams] = useSearchParams();
  const [indice, setIndice] = useState<ItemIndice[] | null>(null);
  const [erroIndice, setErroIndice] = useState<string | null>(null);
  const [atual, setAtual] = useState<BalanceteUT | null>(null);
  const [carregandoUt, setCarregandoUt] = useState(false);
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const { perfil } = useAuth();
  const { coord, filtroUt: utsFiltro } = useCoordenadorFiltro();
  // Admin importa para qualquer UT; coordenador, só para as UTs dele
  const podeImportar = perfil?.papel === 'admin' || (perfil?.uts.length ?? 0) > 0;
  const [importando, setImportando] = useState(false);
  const [abertas, setAbertas] = useState<Set<string>>(new Set());
  const [destaque, setDestaque] = useState<string | null>(null);

  const carregarIndice = useCallback(async () => {
    const { data, error } = await supabase
      .from('balancete_ut')
      .select('ut_codigo, ut_nome, mes, updated_at')
      .order('mes', { ascending: false });
    if (error) {
      const semTabela = error.code === '42P01' || error.code === 'PGRST205';
      setErroIndice(semTabela ? 'O balancete ainda não foi habilitado no banco de dados.' : error.message);
      setIndice([]);
      return;
    }
    setErroIndice(null);
    setIndice((data ?? []).map((r) => ({ utCodigo: r.ut_codigo, utNome: r.ut_nome, mes: r.mes, atualizadoEm: r.updated_at })));
  }, []);

  useEffect(() => {
    carregarIndice();
  }, [carregarIndice]);

  // Nome da UT: o salvo no balancete ou, se vazio, o do perfil ou do fechamento
  const nomeFechamento = useCallback(
    (codigo: string) => {
      const doPerfil = perfil?.uts.find((u) => u.codigo === codigo)?.nome;
      if (doPerfil) return doPerfil;
      for (const m of meses) {
        const u = m.fechamento.uts.find((x) => x.codigo === codigo);
        if (u) return u.nome;
      }
      return '';
    },
    [meses, perfil]
  );
  const nomeUt = useCallback((i: { utCodigo: string; utNome: string }) => i.utNome || nomeFechamento(i.utCodigo) || i.utCodigo, [nomeFechamento]);

  const mesesDisponiveis = useMemo(() => [...new Set((indice ?? []).map((i) => i.mes))].sort().reverse(), [indice]);
  const mesParam = params.get('mes');
  const utParam = params.get('ut');
  const mes = mesParam && (mesesDisponiveis.includes(mesParam) || !indice) ? mesParam : mesesDisponiveis[0] ?? mesParam;
  const utsDoMes = useMemo(
    () =>
      (indice ?? [])
        .filter((i) => i.mes === mes && (!utsFiltro || utsFiltro(i.utCodigo)))
        .sort((a, b) => nomeUt(a).localeCompare(nomeUt(b))),
    [indice, mes, nomeUt, utsFiltro]
  );
  const ut = utParam && utsDoMes.some((i) => i.utCodigo === utParam) ? utParam : utParam && indice === null ? utParam : utsDoMes[0]?.utCodigo ?? null;
  const pedidoSemBalancete = !!utParam && !!indice && !(indice.some((i) => i.utCodigo === utParam && i.mes === mes));

  const escolher = (novoUt: string | null, novoMes: string | null) => {
    const p = new URLSearchParams();
    if (novoMes) p.set('mes', novoMes);
    if (novoUt) p.set('ut', novoUt);
    setParams(p, { replace: true });
  };

  // Carrega o balancete da UT escolhida
  useEffect(() => {
    if (!ut || !mes || pedidoSemBalancete) {
      setAtual(null);
      return;
    }
    let cancelado = false;
    setCarregandoUt(true);
    supabase
      .from('balancete_ut')
      .select('ut_codigo, ut_nome, mes, updated_at, payload')
      .eq('ut_codigo', ut)
      .eq('mes', mes)
      .maybeSingle()
      .then(({ data }) => {
        if (cancelado) return;
        setAtual(data ? lerLinhaTabela(data) : null);
        setAbertas(new Set());
        setDestaque(null);
        setCarregandoUt(false);
      });
    return () => {
      cancelado = true;
    };
  }, [ut, mes, pedidoSemBalancete]);

  const arvore = useMemo(() => (atual ? montarArvore(atual.balancete.linhas) : []), [atual]);

  const abrirConta = (c: ContaArvore) => {
    const porCodigo = new Map(arvore.map((x) => [x.codigo, x]));
    const s = new Set(abertas);
    let pai = c.pai;
    while (pai) {
      s.add(pai);
      pai = porCodigo.get(pai)?.pai ?? '';
    }
    if (!c.folha) s.add(c.codigo);
    setAbertas(s);
    setDestaque(c.codigo);
    setTimeout(() => document.getElementById(`conta-${c.codigo}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  };

  const remover = async () => {
    if (!atual || !window.confirm(`Remover o balancete de ${nomeUt(atual)} em ${rotuloMes(atual.mes)}?`)) return;
    const { error } = await supabase.from('balancete_ut').delete().eq('ut_codigo', atual.utCodigo).eq('mes', atual.mes);
    if (error) return window.alert(`Não foi possível remover: ${error.message}`);
    await carregarIndice();
    escolher(null, atual.mes);
  };

  /* ── Estados vazios ── */

  if (indice === null) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  const painelImportar = podeImportar && importando && (
    <ImportarBalancete
      mesInicial={mes ?? meses[0]?.mes ?? null}
      onFechar={() => setImportando(false)}
      onPublicado={async (novoUt, novoMes) => {
        await carregarIndice();
        escolher(novoUt, novoMes);
      }}
    />
  );

  const botaoImportar = podeImportar && !importando && (
    <div className="flex items-center gap-2 flex-wrap justify-center">
      {perfil?.papel === 'admin' && (
        <Link
          to="/importar-sig"
          className="border border-border bg-card px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 hover:bg-accent transition-colors text-sm"
        >
          <CloudDownload className="w-4 h-4" />
          Puxar do SIG+
        </Link>
      )}
      <button
        type="button"
        onClick={() => setImportando(true)}
        className="bg-primary text-primary-foreground px-5 py-2.5 rounded-xl font-bold flex items-center gap-2 hover:opacity-90 transition-opacity text-sm"
      >
        <Upload className="w-4 h-4" />
        Importar balancete
      </button>
    </div>
  );

  if (indice.length === 0) {
    return (
      <div className="space-y-6 max-w-[1500px] mx-auto">
        {painelImportar}
        <div className="flex flex-col items-center justify-center min-h-[50vh] text-center px-6">
          <div className="w-16 h-16 rounded-2xl bg-brand flex items-center justify-center mb-6">
            <FileSpreadsheet className="w-8 h-8 text-brand-foreground" />
          </div>
          <h1 className="text-2xl font-extrabold tracking-tight mb-2">Nenhum balancete publicado</h1>
          <p className="text-muted-foreground max-w-md mb-6">
            {erroIndice ?? 'O balancete mostra, conta a conta, de onde veio o resultado de cada UT no fechamento.'}
            {!podeImportar && !erroIndice && ' Assim que for importado, ele aparece aqui.'}
          </p>
          {botaoImportar}
        </div>
      </div>
    );
  }

  /* ── Números do topo ── */

  const k = COLS[periodo];
  const linhas = atual?.balancete.linhas ?? [];
  const rl = acharResumo(linhas, 'total receitas liquidas');
  const desp = acharResumo(linhas, 'total despesas (com');
  const mb = acharResumo(linhas, 'total margem bruta - com');
  const mbPct = percentualApos(linhas, mb);
  const colab = acharResumo(linhas, '** numero de colaboradores');

  const folhas = arvore.filter((c) => c.folha);
  // Sem a linha de margem no arquivo, soma as variações das contas
  const difMargem = mb ? valor(mb, k.real) - valor(mb, k.radar) : folhas.reduce((s, c) => s + variacao(c, periodo), 0);
  const semRadar = !!atual && !temColuna(linhas, k.radar);
  const grupos = arvore.filter((c) => c.nivel === 0);

  const utFechamento = atual
    ? meses.find((m) => m.mes === atual.mes)?.fechamento.uts.find((u) => u.codigo === atual.utCodigo)
    : undefined;

  const ind = (l: LinhaBalancete | undefined, titulo: string) => {
    if (!l) return null;
    const radar = valor(l, k.radar);
    const real = valor(l, k.real);
    const d = real - radar;
    return (
      <Indicador
        titulo={titulo}
        real={fmtMoeda(real)}
        radar={fmtMoeda(radar)}
        dif={`${d > 0 ? '+' : ''}${fmtMoeda(d)}`}
        favoravel={Math.abs(d) < 0.5 ? null : d > 0}
      />
    );
  };

  return (
    <div className="space-y-6 max-w-[1500px] mx-auto">
      {painelImportar}

      <header className="space-y-3">
        <div className="relative overflow-hidden rounded-2xl bg-brand text-white px-6 py-6 md:px-9 md:py-8 flex flex-col lg:flex-row lg:items-center justify-between gap-5">
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 hidden sm:flex items-stretch gap-5 pr-10">
            <span className="w-10 -skew-x-[28deg] bg-white/[0.07]" />
            <span className="w-10 -skew-x-[28deg] bg-white/[0.11]" />
            <span className="w-10 -skew-x-[28deg] bg-white/[0.16]" />
          </div>
          <div className="relative min-w-0">
            <p className="text-sm font-semibold text-white/80">Balancete{mes ? ` de ${rotuloMes(mes)}` : ''}</p>
            <h1 className="font-display text-2xl md:text-4xl md:leading-[1.15] font-extrabold tracking-tight break-words">
              {atual ? nomeUt(atual) : ut ? nomeUt({ utCodigo: ut, utNome: '' }) : 'Escolha uma UT'}
            </h1>
            {(atual?.utCodigo ?? ut) && <p className="text-sm text-white/80 tabular-nums mt-1">{atual?.utCodigo ?? ut}</p>}
          </div>
          {mesesDisponiveis.length > 1 && (
            <div role="group" aria-label="Mês do balancete" className="relative inline-flex self-start lg:self-auto shrink-0 rounded-full bg-black/15 p-1 backdrop-blur-sm">
              {[...mesesDisponiveis].reverse().map((m) => (
                <button
                  key={m}
                  type="button"
                  onClick={() => escolher(indice.some((i) => i.mes === m && i.utCodigo === ut) ? ut : null, m)}
                  aria-pressed={m === mes}
                  title={rotuloMes(m)}
                  className={
                    'px-4 py-1.5 rounded-full text-sm font-bold capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ' +
                    (m === mes ? 'bg-white text-black shadow-sm' : 'text-white hover:bg-white/15')
                  }
                >
                  {rotuloMesCurto(m)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
          <div className="flex flex-col sm:flex-row gap-3 w-full md:max-w-3xl">
          <FiltroCoordenador className="w-full sm:max-w-[16rem] shrink-0" onTrocar={() => escolher(null, mes)} />
          <label className="block w-full">
            <span className="text-xs font-semibold text-muted-foreground">UT ({utsDoMes.length} com balancete neste mês)</span>
            <select
              value={ut ?? ''}
              onChange={(e) => escolher(e.target.value, mes)}
              className="mt-1 block w-full h-11 px-3 rounded-xl border border-input bg-background text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
            >
              {pedidoSemBalancete && ut && <option value={ut}>{nomeUt({ utCodigo: ut, utNome: '' })} (sem balancete)</option>}
              {!ut && utsDoMes.length === 0 && <option value="">Nenhuma UT com balancete neste mês</option>}
              {utsDoMes.map((i) => (
                <option key={i.utCodigo} value={i.utCodigo}>
                  {nomeUt(i)} · {i.utCodigo}
                </option>
              ))}
            </select>
          </label>
          </div>
          <div className="flex items-center gap-2 flex-wrap">
            <div role="group" aria-label="Período" className="inline-flex rounded-xl border border-border p-1 bg-card">
              {(['mes', 'acum'] as const).map((p) => (
                <button
                  key={p}
                  type="button"
                  onClick={() => setPeriodo(p)}
                  aria-pressed={periodo === p}
                  className={`px-4 py-1.5 rounded-lg text-sm font-bold transition-colors ${periodo === p ? 'bg-primary text-primary-foreground' : 'text-muted-foreground hover:text-foreground'}`}
                >
                  {p === 'mes' ? 'Mês' : 'Acumulado'}
                </button>
              ))}
            </div>
            {botaoImportar}
            {podeImportar && atual && (
              <button
                type="button"
                onClick={remover}
                aria-label="Remover este balancete"
                title="Remover este balancete"
                className="h-11 w-11 flex items-center justify-center rounded-xl border border-border text-muted-foreground hover:text-red-500 hover:bg-red-500/10"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      </header>

      {carregandoUt ? (
        <div className="flex items-center justify-center min-h-[30vh]">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
        </div>
      ) : !atual ? (
        <div className="bg-card rounded-2xl border border-border p-10 text-center">
          <h2 className="text-lg font-bold mb-1">{!ut && coord ? 'Nenhum balancete para este filtro' : 'Balancete desta UT ainda não foi importado'}</h2>
          <p className="text-sm text-muted-foreground">
            {!ut && coord
              ? `Nenhuma UT deste coordenador tem balancete de ${mes ? rotuloMes(mes) : 'este mês'}. Escolha outro coordenador ou outro mês.`
              : `${mes ? `Não há balancete de ${rotuloMes(mes)} para esta UT.` : 'Escolha um mês e uma UT.'} Escolha outra UT na lista acima.`}
          </p>
        </div>
      ) : (
        <>
          {semRadar && (
            <p role="alert" className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
              Este balancete veio sem a coluna Radar {periodo === 'mes' ? 'do mês' : 'acumulado'}, então as diferenças abaixo
              aparecem contra zero. Puxe ou importe de novo do SIG+ com a coluna Radar.
            </p>
          )}

          <section className="bg-ink text-ink-foreground rounded-2xl p-6 md:p-8" aria-label="Resultado da UT">
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 lg:gap-0 lg:divide-x lg:divide-white/15">
              <div className="lg:pr-8">
                <p className="text-sm text-white/60">%MB real {periodo === 'mes' ? 'do mês' : 'acumulado'}</p>
                <p className="mt-1 text-5xl md:text-6xl font-extrabold tracking-tighter tabular-nums leading-none">
                  {mbPct ? fmtPct(valor(mbPct, k.real)) : '—'}
                </p>
                {mbPct && (
                  <p className="mt-2 text-xs text-white/60 tabular-nums">
                    Radar {fmtPct(valor(mbPct, k.radar))},{' '}
                    <span className={`font-semibold ${valor(mbPct, k.real) >= valor(mbPct, k.radar) ? 'text-emerald-300' : 'text-red-300'}`}>
                      {fmtPP(valor(mbPct, k.real) - valor(mbPct, k.radar))}
                    </span>
                  </p>
                )}
              </div>
              <div className="lg:px-8">{ind(rl, 'Receita líquida')}</div>
              <div className="lg:px-8">{ind(desp, 'Despesas (com enc. fin.)')}</div>
              <div className="lg:pl-8">{ind(mb, 'Margem bruta (com enc. fin.)')}</div>
            </div>
            {colab && (
              <p className="mt-6 pt-5 border-t border-white/15 text-xs text-white/60 tabular-nums">
                Colaboradores: real <strong className="text-white">{fmtNum(valor(colab, k.real))}</strong>, radar {fmtNum(valor(colab, k.radar))}, orçado{' '}
                {fmtNum(valor(colab, k.orc))}.{' '}
                Atualizado em {new Date(atual.atualizadoEm).toLocaleDateString('pt-BR')}.
              </p>
            )}
          </section>


          <Analise
            key={`${atual.utCodigo}-${atual.mes}-${periodo}`}
            folhas={folhas}
            periodo={periodo}
            difMargem={difMargem}
            onAbrir={abrirConta}
          />

          <RascunhoJustificativa
            key={`${atual.utCodigo}-${atual.mes}`}
            utCodigo={atual.utCodigo}
            utNome={nomeUt(atual)}
            mes={atual.mes}
            linhas={linhas}
            arvore={arvore}
            utFechamento={utFechamento}
          />

          {mb && <Ponte grupos={grupos} periodo={periodo} mbRadar={valor(mb, k.radar)} mbReal={valor(mb, k.real)} onAbrir={abrirConta} />}

          <TabelaBalancete
            linhas={linhas}
            arvore={arvore}
            periodo={periodo}
            abertas={abertas}
            setAbertas={setAbertas}
            destaque={destaque}
          />
        </>
      )}
    </div>
  );
};

export default Balancete;
