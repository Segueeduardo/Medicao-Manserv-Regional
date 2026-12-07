import { useMemo, useState } from 'react';
import { Upload, Search, FileSpreadsheet, Loader2, X } from 'lucide-react';
import { Link } from 'react-router-dom';

import { useFechamento } from '../context/FechamentoContext';
import { useAuth } from '../context/AuthContext';
import { FiltroCoordenador, useCoordenadorFiltro } from '../context/CoordenadorFiltroContext';
import type { FiltroCategoria, ValoresUT } from '../types/fechamento.types';
import { TOLERANCIA_PP } from '../types/fechamento.types';
import { classificar, fmtMoeda, fmtPct, fmtPP, rotuloMes, rotuloMesCurto, totaisDoFechamento } from '../lib/fechamento';
import KpiCardsGrid, { type ResumoCategoria } from '../components/dashboard/KpiCards';
import UTTable from '../components/dashboard/UTTable';
import RankingMeta from '../components/dashboard/RankingMeta';

const TITULO_FILTRO: Record<FiltroCategoria, string> = {
  todas: 'Todas as UTs',
  baixa: 'Baixa performance',
  negativa: 'Negativas',
  emLinha: 'Em linha com a meta',
  alta: 'Alta performance',
};

const semAcento = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

const Indicador = ({ titulo, real, orcado, dif }: { titulo: string; real: string; orcado: string; dif: string }) => (
  <div>
    <p className="text-sm text-white/60">{titulo}</p>
    <p className="mt-1 text-2xl md:text-3xl font-bold tracking-tight tabular-nums">{real}</p>
    <p className="mt-1 text-xs text-white/60 tabular-nums">
      Orçado {orcado}, diferença de <span className="font-semibold text-white whitespace-nowrap">{dif}</span>
    </p>
  </div>
);

const Home = () => {
  const { fechamento: fechamentoMes, ultimaAtualizacao, carregando, meses, mesSelecionado, selecionarMes } = useFechamento();
  const { isAdmin, veTudo } = useAuth();
  const { filtroUt } = useCoordenadorFiltro();
  // Com coordenador escolhido, tudo (totais, ranking, cartões e tabela) considera só as UTs dele
  const fechamento = useMemo(
    () => (fechamentoMes && filtroUt ? { ...fechamentoMes, uts: fechamentoMes.uts.filter((u) => filtroUt(u.codigo)), total: null } : fechamentoMes),
    [fechamentoMes, filtroUt]
  );
  const [filtro, setFiltro] = useState<FiltroCategoria>('todas');
  const [busca, setBusca] = useState('');

  const metaMB = fechamento?.metaMB ?? 12;

  const resumo = useMemo(() => {
    const r: Record<FiltroCategoria, ResumoCategoria> = {
      todas: { qtd: 0, mbReal: 0 },
      negativa: { qtd: 0, mbReal: 0 },
      baixa: { qtd: 0, mbReal: 0 },
      emLinha: { qtd: 0, mbReal: 0 },
      alta: { qtd: 0, mbReal: 0 },
    };
    for (const ut of fechamento?.uts ?? []) {
      for (const k of ['todas', classificar(ut.real.pctMB, metaMB)] as const) {
        r[k].qtd += 1;
        r[k].mbReal += ut.real.mb;
      }
    }
    return r;
  }, [fechamento, metaMB]);

  const utsFiltradas = useMemo(() => {
    const termo = semAcento(busca.trim());
    return (fechamento?.uts ?? []).filter(
      (ut) =>
        (filtro === 'todas' || classificar(ut.real.pctMB, metaMB) === filtro) &&
        (!termo || semAcento(ut.descricao).includes(termo))
    );
  }, [fechamento, filtro, busca, metaMB]);

  if (carregando) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (!fechamentoMes || fechamentoMes.uts.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] text-center px-6">
        <div className="w-16 h-16 rounded-2xl bg-brand flex items-center justify-center mb-6">
          <FileSpreadsheet className="w-8 h-8 text-brand-foreground" />
        </div>
        <h1 className="text-2xl font-extrabold tracking-tight mb-2">Nenhum fechamento carregado</h1>
        <p className="text-muted-foreground max-w-md mb-6">
          {isAdmin
            ? 'Importe a planilha de fechamento de medição (Orç x Real) para ver as UTs classificadas por %MB.'
            : veTudo
            ? 'Ainda não há fechamento publicado. Assim que o administrador publicar, ele aparece aqui.'
            : 'Ainda não há fechamento publicado para as suas UTs. Assim que o administrador publicar, ele aparece aqui.'}
        </p>
        {isAdmin && (
          <Link
            to="/admin"
            className="bg-primary text-primary-foreground px-6 py-3 rounded-xl font-bold flex items-center gap-2 hover:opacity-90 transition-opacity"
          >
            <Upload className="w-4 h-4" />
            Importar planilha
          </Link>
        )}
      </div>
    );
  }

  if (!fechamento) return null;
  const total = totaisDoFechamento(fechamento);
  const difMoeda = (v: ValoresUT, campo: 'recLiq' | 'mb') => `${v[campo] > 0 ? '+' : ''}${fmtMoeda(v[campo])}`;

  const curto = (n: number) => fmtPct(n).replace(',0%', '%');
  const mes = mesSelecionado ? rotuloMes(mesSelecionado) : fechamento.aba.split('(')[0].trim().toLowerCase();

  return (
    <div className="space-y-6 max-w-[1500px] mx-auto">
      <header className="space-y-3">
        {/* Faixa do título: laranja Manserv com letra branca, nos dois temas */}
        <div className="relative overflow-hidden rounded-2xl bg-brand text-white px-6 py-6 md:px-9 md:py-8 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
          {/* Traços inclinados, eco do símbolo da Manserv */}
          <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 right-0 hidden sm:flex items-stretch gap-5 pr-10">
            <span className="w-10 -skew-x-[28deg] bg-white/[0.07]" />
            <span className="w-10 -skew-x-[28deg] bg-white/[0.11]" />
            <span className="w-10 -skew-x-[28deg] bg-white/[0.16]" />
          </div>

          <h1 className="relative font-display text-3xl md:text-[2.75rem] md:leading-[1.1] font-medium tracking-tight">
            {mes ? (
              <>
                Fechamento de <span className="font-extrabold whitespace-nowrap">{mes}</span>
              </>
            ) : (
              'Fechamento de medição'
            )}
          </h1>

          {meses.length > 1 && (
            <div
              role="group"
              aria-label="Mês do fechamento"
              className="relative inline-flex self-start sm:self-auto shrink-0 rounded-full bg-black/15 p-1 backdrop-blur-sm"
            >
              {[...meses].reverse().map((m) => (
                <button
                  key={m.mes}
                  type="button"
                  onClick={() => selecionarMes(m.mes)}
                  aria-pressed={m.mes === mesSelecionado}
                  title={rotuloMes(m.mes)}
                  className={
                    'px-4 py-1.5 rounded-full text-sm font-bold capitalize transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-white ' +
                    (m.mes === mesSelecionado
                      ? 'bg-white text-black shadow-sm'
                      : 'text-white hover:bg-white/15')
                  }
                >
                  {rotuloMesCurto(m.mes)}
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-3 px-1">
          <div className="flex flex-col sm:flex-row sm:items-end gap-3 min-w-0">
          <FiltroCoordenador className="w-full sm:w-64 shrink-0" onTrocar={() => setBusca('')} />
          <p className="text-sm text-muted-foreground sm:pb-3">
            Orçado x real{fechamento.periodo ? ` em ${fechamento.periodo}` : ''}. Meta de %MB de {curto(metaMB)}; de{' '}
            {curto(metaMB - TOLERANCIA_PP)} a {curto(metaMB + TOLERANCIA_PP)} a UT está em linha.
          </p>
          </div>
          {ultimaAtualizacao && (
            <p className="text-xs text-muted-foreground whitespace-nowrap sm:pb-3">
              Atualizado em {ultimaAtualizacao.toLocaleDateString('pt-BR')} às{' '}
              {ultimaAtualizacao.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
            </p>
          )}
        </div>
      </header>

      <section className="bg-ink text-ink-foreground rounded-2xl p-6 md:p-8 space-y-6" aria-label="Resultado do período">
        <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)_minmax(0,1fr)] gap-6 lg:gap-10 lg:items-end">
          <div>
            <p className="text-sm text-white/60">%MB real do período</p>
            <p className="mt-1 text-6xl md:text-7xl font-extrabold tracking-tighter tabular-nums leading-none">
              {fmtPct(total.real.pctMB)}
            </p>
            <p className="mt-3 text-xs text-white/60 tabular-nums">
              Orçado {fmtPct(total.orcamento.pctMB)}, diferença de{' '}
              <span className="font-semibold text-white whitespace-nowrap">{fmtPP(total.diferenca.pctMB)}</span>
            </p>
          </div>
          <div className="lg:border-l lg:border-white/15 lg:pl-10">
            <Indicador
              titulo="Receita líquida real"
              real={fmtMoeda(total.real.recLiq)}
              orcado={fmtMoeda(total.orcamento.recLiq)}
              dif={difMoeda(total.diferenca, 'recLiq')}
            />
          </div>
          <div className="lg:border-l lg:border-white/15 lg:pl-10">
            <Indicador
              titulo="Margem bruta real"
              real={fmtMoeda(total.real.mb)}
              orcado={fmtMoeda(total.orcamento.mb)}
              dif={difMoeda(total.diferenca, 'mb')}
            />
          </div>
        </div>
        <div className="border-t border-white/15 pt-6">
          <RankingMeta
            uts={fechamento.uts}
            metaMB={metaMB}
            recLiqReal={total.real.recLiq}
            mbReal={total.real.mb}
            onSelecionar={(ut) => {
              setFiltro('todas');
              setBusca(ut.codigo || ut.nome);
              document.getElementById('tabela-uts')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
            }}
          />
        </div>
      </section>

      <KpiCardsGrid resumo={resumo} metaMB={metaMB} filtro={filtro} onFiltro={setFiltro} />

      <section className="bg-card rounded-2xl border border-border overflow-hidden scroll-mt-4" aria-label="UTs" id="tabela-uts">
        <div className="p-5 border-b border-border flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-lg font-bold tracking-tight">{TITULO_FILTRO[filtro]}</h2>
            <p className="text-sm text-muted-foreground">
              {utsFiltradas.length} {utsFiltradas.length === 1 ? 'UT' : 'UTs'}. Clique em uma linha para ver a justificativa.
            </p>
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
            <input
              type="search"
              value={busca}
              onChange={(e) => setBusca(e.target.value)}
              placeholder="Buscar UT, cliente ou código"
              aria-label="Buscar UT"
              className="w-full h-10 pl-9 pr-9 rounded-xl border border-input bg-background text-sm [&::-webkit-search-cancel-button]:hidden"
            />
            {busca && (
              <button
                type="button"
                onClick={() => setBusca('')}
                aria-label="Limpar busca"
                className="absolute right-2 top-1/2 -translate-y-1/2 p-1 rounded-md text-muted-foreground hover:text-foreground"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
        <UTTable uts={utsFiltradas} metaMB={metaMB} />
      </section>
    </div>
  );
};

export default Home;
