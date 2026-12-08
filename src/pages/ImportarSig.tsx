import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertTriangle, ArrowRight, Bookmark, CheckCircle2, FileUp, Loader2, RefreshCw } from 'lucide-react';
import { supabase } from '../lib/supabase';
import { useFechamento } from '../context/FechamentoContext';
import { ehMesValido, fmtMoeda, fmtPct, rotuloMes } from '../lib/fechamento';
import {
  SIG_ORIGEM, codigoAtalho, ehDadosSig, lerBalancetesSig,
  type BalanceteSig, type DadosSig, type MensagemSig,
} from '../lib/sigBalancetes';

type Fase = 'inicio' | 'aguardando' | 'conferir' | 'publicando' | 'publicado';

interface Progresso {
  feito: number;
  total: number;
  ut: string;
}

const POR_VEZ = 8;

const quando = (iso: string) =>
  `${new Date(iso).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })} às ${new Date(iso).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}`;

/**
 * Puxa os balancetes de todas as UTs do SIG+ de uma vez. O atalho
 * "Balancetes SIG+" (barra de favoritos) abre esta tela a partir do SIG+ e
 * manda para cá o que leu; aqui o admin confere e publica.
 */
const ImportarSig = () => {
  const { meses } = useFechamento();
  // Aberta pelo atalho no SIG+: a janela do SIG+ fica em window.opener
  const abertaPeloSig = typeof window !== 'undefined' && !!window.opener;
  const [fase, setFase] = useState<Fase>(abertaPeloSig ? 'aguardando' : 'inicio');
  const [progresso, setProgresso] = useState<Progresso | null>(null);
  const [dados, setDados] = useState<DadosSig | null>(null);
  const [itens, setItens] = useState<BalanceteSig[]>([]);
  const [marcados, setMarcados] = useState<Set<string>>(new Set());
  const [existentes, setExistentes] = useState<Map<string, string>>(new Map());
  const [erro, setErro] = useState<string | null>(null);
  const [publicados, setPublicados] = useState(0);
  const atalho = useRef<HTMLAnchorElement>(null);

  // O React não aceita href "javascript:" no JSX; o atalho recebe o código aqui
  useEffect(() => {
    atalho.current?.setAttribute('href', codigoAtalho(window.location.origin));
  }, [fase]);

  const nomeFechamento = useCallback(
    (codigo: string) => {
      for (const m of meses) {
        const u = m.fechamento.uts.find((x) => x.codigo === codigo);
        if (u) return u.nome;
      }
      return '';
    },
    [meses]
  );

  const receber = useCallback((d: DadosSig) => {
    if (!ehMesValido(d.periodo)) {
      setErro('Não consegui saber o mês do balancete no filtro do SIG+. Escolha o mês no SIG+ e puxe de novo.');
      setFase('inicio');
      return;
    }
    const lidos = lerBalancetesSig(d);
    setDados(d);
    setItens(lidos);
    setMarcados(new Set(lidos.filter((i) => i.balancete && !i.erro && !i.incompleto).map((i) => i.codigo)));
    setErro(null);
    setFase('conferir');
  }, []);

  // Conversa com o script que roda no SIG+
  useEffect(() => {
    if (!abertaPeloSig) return;
    let respondeu = false;
    const aoReceber = (ev: MessageEvent) => {
      if (ev.origin !== SIG_ORIGEM) return;
      const msg = ev.data as MensagemSig;
      if (!msg || msg.fonte !== 'sig-balancetes') return;
      respondeu = true;
      if (msg.tipo === 'progresso') setProgresso({ feito: msg.feito, total: msg.total, ut: msg.ut });
      else if (msg.tipo === 'erro') {
        setErro(`O SIG+ não deixou ler os balancetes: ${msg.mensagem}`);
        setFase('inicio');
      } else if (msg.tipo === 'dados' && ehDadosSig(msg.dados)) {
        window.opener?.postMessage({ fonte: 'importar-sig', tipo: 'recebido' }, SIG_ORIGEM);
        receber(msg.dados);
      }
    };
    window.addEventListener('message', aoReceber);
    // Avisa o SIG+ que esta tela está pronta, até ele responder
    const avisar = () => window.opener?.postMessage({ fonte: 'importar-sig', tipo: 'pronto' }, SIG_ORIGEM);
    avisar();
    const timer = window.setInterval(() => {
      if (!respondeu) avisar();
    }, 1000);
    return () => {
      window.removeEventListener('message', aoReceber);
      window.clearInterval(timer);
    };
  }, [abertaPeloSig, receber]);

  // Quais UTs já têm balancete publicado neste mês
  useEffect(() => {
    if (!dados) return;
    supabase
      .from('balancete_ut')
      .select('ut_codigo, updated_at')
      .eq('mes', dados.periodo)
      .then(({ data }) => setExistentes(new Map((data ?? []).map((r) => [r.ut_codigo as string, r.updated_at as string]))));
  }, [dados]);

  const abrirArquivo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    file
      .text()
      .then((t) => {
        const d = JSON.parse(t);
        if (!ehDadosSig(d)) throw new Error();
        receber(d);
      })
      .catch(() => setErro('Este arquivo não é o que o atalho do SIG+ salva (balancetes-sig-AAAA-MM.json).'));
  };

  const alternar = (codigo: string) =>
    setMarcados((m) => {
      const n = new Set(m);
      if (n.has(codigo)) n.delete(codigo);
      else n.add(codigo);
      return n;
    });

  const publicaveis = useMemo(() => itens.filter((i) => i.balancete && !i.erro), [itens]);
  const escolhidos = publicaveis.filter((i) => marcados.has(i.codigo));

  const publicar = async () => {
    if (!dados || !escolhidos.length) return;
    setFase('publicando');
    setErro(null);
    setPublicados(0);
    const agora = new Date().toISOString();
    for (let i = 0; i < escolhidos.length; i += POR_VEZ) {
      const lote = escolhidos.slice(i, i + POR_VEZ).map((u) => ({
        ut_codigo: u.codigo,
        mes: dados.periodo,
        ut_nome: nomeFechamento(u.codigo) || u.nome,
        payload: u.balancete,
        updated_at: agora,
      }));
      const { error } = await supabase.from('balancete_ut').upsert(lote, { onConflict: 'ut_codigo,mes' });
      if (error) {
        setErro(`Parei depois de ${i} balancetes: ${error.message}`);
        setFase('conferir');
        return;
      }
      setPublicados(i + lote.length);
    }
    setFase('publicado');
  };

  const botaoAtalho = (
    <a
      ref={atalho}
      href="#"
      onClick={(e) => {
        e.preventDefault();
        alert('Arraste este botão para a barra de favoritos do navegador. Depois, use o atalho com o SIG+ aberto.');
      }}
      className="inline-flex items-center gap-2 rounded-xl bg-brand text-brand-foreground px-4 py-2.5 font-bold text-sm cursor-grab active:cursor-grabbing"
    >
      <Bookmark className="w-4 h-4" />
      Balancetes SIG+
    </a>
  );

  const comErro = itens.filter((i) => i.erro);
  const incompletos = itens.filter((i) => !i.erro && i.incompleto);

  return (
    <div className="space-y-6 max-w-[1200px] mx-auto">
      <header className="space-y-2">
        <h1 className="text-3xl font-extrabold tracking-tight">Balancetes do SIG+</h1>
        <p className="text-muted-foreground">
          Puxa o balancete de todas as UTs do SIG+ de uma vez, para conferir e publicar aqui.
        </p>
      </header>

      {erro && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-700 dark:text-red-300 flex gap-2" role="alert">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}

      {fase === 'inicio' && (
        <section className="bg-card rounded-2xl border border-border p-5 md:p-6 space-y-5">
          <div className="space-y-3">
            <h2 className="text-lg font-bold">Como puxar</h2>
            <ol className="list-decimal pl-5 space-y-2 text-sm leading-relaxed max-w-[75ch]">
              <li>
                Arraste o botão abaixo para a barra de favoritos do navegador (só na primeira vez).
                <div className="mt-2">{botaoAtalho}</div>
              </li>
              <li>Entre no SIG+, abra Meus Contratos e escolha o mês no filtro do topo.</li>
              <li>
                Clique no favorito <strong>Balancetes SIG+</strong>. Ele lê o balancete de cada UT da lista do SIG+ e abre esta tela com tudo
                para conferir.
              </li>
              <li>Confira a lista e clique em Publicar. Puxar de novo o mesmo mês substitui o que já estava publicado.</li>
            </ol>
          </div>
          <div className="border-t border-border pt-4">
            <label className="inline-flex items-center gap-2 text-sm font-semibold cursor-pointer text-muted-foreground hover:text-foreground">
              <FileUp className="w-4 h-4" />
              <span className="underline underline-offset-4">Abrir o arquivo que o atalho salvou</span>
              <input type="file" accept=".json,application/json" onChange={abrirArquivo} className="sr-only" />
            </label>
            <p className="text-xs text-muted-foreground mt-1">Se o atalho não conseguir abrir esta tela, ele salva um arquivo balancetes-sig-AAAA-MM.json.</p>
          </div>
        </section>
      )}

      {fase === 'aguardando' && (
        <section className="bg-card rounded-2xl border border-border p-8 flex flex-col items-center text-center gap-4">
          <Loader2 className="w-8 h-8 animate-spin text-muted-foreground" />
          {progresso ? (
            <>
              <p className="text-lg font-bold">
                Lendo {progresso.feito + 1 > progresso.total ? progresso.total : progresso.feito + 1} de {progresso.total} UTs no SIG+
              </p>
              <p className="text-sm text-muted-foreground">{progresso.ut}</p>
              <div className="w-full max-w-md h-2 rounded-full bg-muted overflow-hidden">
                <div className="h-full bg-brand transition-all" style={{ width: `${Math.round((progresso.feito / Math.max(progresso.total, 1)) * 100)}%` }} />
              </div>
            </>
          ) : (
            <p className="text-lg font-bold">Esperando o SIG+ começar a mandar os balancetes</p>
          )}
          <p className="text-xs text-muted-foreground">Deixe a janela do SIG+ aberta até terminar.</p>
        </section>
      )}

      {(fase === 'conferir' || fase === 'publicando') && dados && (
        <section className="bg-card rounded-2xl border border-border p-5 md:p-6 space-y-4">
          <div className="flex flex-col md:flex-row md:items-end justify-between gap-3">
            <div>
              <h2 className="text-lg font-bold">
                {itens.length} UTs de {rotuloMes(dados.periodo)}
              </h2>
              <p className="text-sm text-muted-foreground">
                Lidos do SIG+ em {quando(dados.geradoEm)}. Marque os que vão para o sistema.
                {incompletos.length > 0 && ` ${incompletos.length} parecem incompletos (sem receita ou margem de -100%) e ficaram desmarcados.`}
                {comErro.length === 1 && ' 1 não pôde ser lido.'}
                {comErro.length > 1 && ` ${comErro.length} não puderam ser lidos.`}
              </p>
            </div>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={() => setMarcados(new Set(publicaveis.map((i) => i.codigo)))}
                disabled={fase === 'publicando'}
                className="h-10 px-3 rounded-xl border border-border text-sm font-semibold whitespace-nowrap hover:bg-accent disabled:opacity-50"
              >
                Marcar todos
              </button>
              <button
                type="button"
                onClick={publicar}
                disabled={fase === 'publicando' || escolhidos.length === 0}
                className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-bold flex items-center gap-2 whitespace-nowrap hover:opacity-90 disabled:opacity-50"
              >
                {fase === 'publicando' ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {fase === 'publicando'
                  ? `Publicando ${publicados} de ${escolhidos.length}`
                  : `Publicar ${escolhidos.length} balancete${escolhidos.length === 1 ? '' : 's'}`}
              </button>
            </div>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border">
            <table className="w-full min-w-[760px] text-sm">
              <thead className="bg-muted/60 text-left text-xs font-semibold text-muted-foreground">
                <tr>
                  <th className="px-3 py-2.5 w-10" scope="col"><span className="sr-only">Publicar</span></th>
                  <th className="px-3 py-2.5" scope="col">UT</th>
                  <th className="px-3 py-2.5 text-right" scope="col">Receita líquida</th>
                  <th className="px-3 py-2.5 text-right" scope="col">Margem</th>
                  <th className="px-3 py-2.5 text-right" scope="col">%MB</th>
                  <th className="px-3 py-2.5 w-[220px]" scope="col">Situação</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {itens.map((i) => {
                  const nome = nomeFechamento(i.codigo) || i.nome;
                  const antes = existentes.get(i.codigo);
                  return (
                    <tr key={i.codigo} className={i.erro ? 'bg-red-500/5' : i.incompleto ? 'bg-amber-500/5' : undefined}>
                      <td className="px-3 py-2.5">
                        <input
                          type="checkbox"
                          checked={marcados.has(i.codigo) && !i.erro}
                          disabled={!!i.erro || fase === 'publicando'}
                          onChange={() => alternar(i.codigo)}
                          aria-label={`Publicar ${nome}`}
                          className="w-4 h-4 accent-primary"
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <div className="font-semibold">{nome}</div>
                        <div className="text-xs text-muted-foreground tabular-nums">{i.codigo}</div>
                      </td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{i.recLiq === null ? '–' : fmtMoeda(i.recLiq)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{i.mb === null ? '–' : fmtMoeda(i.mb)}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums whitespace-nowrap">{i.pctMB === null ? '–' : fmtPct(i.pctMB)}</td>
                      <td className="px-3 py-2.5 text-xs">
                        {i.erro ? (
                          <span className="text-red-700 dark:text-red-300 font-medium">{i.erro}</span>
                        ) : (
                          <>
                            {i.incompleto && (
                              <span className="block text-amber-700 dark:text-amber-300 font-medium">Pode estar incompleto</span>
                            )}
                            <span className="text-muted-foreground">{antes ? `Substitui o de ${quando(antes)}` : 'Novo no mês'}</span>
                          </>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {fase === 'publicado' && dados && (
        <section className="bg-card rounded-2xl border border-border p-8 flex flex-col items-center text-center gap-4">
          <CheckCircle2 className="w-10 h-10 text-emerald-600" />
          <p className="text-lg font-bold">
            {publicados} balancete{publicados === 1 ? '' : 's'} publicado{publicados === 1 ? '' : 's'} em {rotuloMes(dados.periodo)}
          </p>
          <div className="flex items-center gap-2 flex-wrap justify-center">
            <Link
              to={`/balancete?mes=${dados.periodo}`}
              className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-sm font-bold flex items-center gap-2 hover:opacity-90"
            >
              Ver os balancetes
              <ArrowRight className="w-4 h-4" />
            </Link>
            <button
              type="button"
              onClick={() => setFase('conferir')}
              className="h-10 px-4 rounded-xl border border-border text-sm font-semibold flex items-center gap-2 hover:bg-accent"
            >
              <RefreshCw className="w-4 h-4" />
              Voltar para a lista
            </button>
          </div>
        </section>
      )}
    </div>
  );
};

export default ImportarSig;
