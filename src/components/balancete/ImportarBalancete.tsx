import React, { useMemo, useState } from 'react';
import * as XLSX from 'xlsx';
import { Upload, FileSpreadsheet, Loader2, AlertTriangle, CheckCircle2, X } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useFechamento } from '../../context/FechamentoContext';
import { useAuth } from '../../context/AuthContext';
import { RE_CODIGO_UT, acharResumo, parseBalancete, type BalanceteLido, valor } from '../../lib/balancete';
import { ehMesValido, fmtMoeda, mesAnterior, rotuloMes } from '../../lib/fechamento';

interface Props {
  mesInicial: string | null;
  onPublicado: (ut: string, mes: string) => void;
  onFechar: () => void;
}

/** Painel de importação do balancete (só aparece para quem está logado) */
const ImportarBalancete: React.FC<Props> = ({ mesInicial, onPublicado, onFechar }) => {
  const { meses } = useFechamento();
  const { perfil } = useAuth();
  // Coordenador só escolhe entre as UTs dele (o banco também barra as demais)
  const utsCoordenador = perfil?.papel === 'coordenador' ? perfil.uts : null;
  const [lido, setLido] = useState<BalanceteLido | null>(null);
  const [arquivo, setArquivo] = useState('');
  const [mes, setMes] = useState(mesInicial ?? mesAnterior());
  const [ut, setUt] = useState(utsCoordenador?.[0]?.codigo ?? '');
  const [nome, setNome] = useState(utsCoordenador?.[0]?.nome ?? '');
  const [erro, setErro] = useState<string | null>(null);
  const [ok, setOk] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  // UTs conhecidas pelos fechamentos publicados, para sugerir código e nome
  const utsConhecidas = useMemo(() => {
    if (utsCoordenador) return utsCoordenador;
    const mapa = new Map<string, string>();
    for (const m of meses) for (const u of m.fechamento.uts) if (u.codigo) mapa.set(u.codigo, u.nome);
    return [...mapa].map(([codigo, n]) => ({ codigo, nome: n })).sort((a, b) => a.nome.localeCompare(b.nome));
  }, [meses, utsCoordenador]);

  const escolherUt = (texto: string) => {
    const codigo = texto.match(RE_CODIGO_UT)?.[0] ?? texto.trim();
    if (utsCoordenador && !utsCoordenador.some((u) => u.codigo === codigo)) return;
    setUt(codigo);
    const conhecida = utsConhecidas.find((u) => u.codigo === codigo);
    if (conhecida) setNome(conhecida.nome);
  };

  const carregar = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErro(null);
    setOk(null);
    setArquivo(file.name);
    const reader = new FileReader();
    reader.onload = (evt) => {
      try {
        const r = parseBalancete(XLSX.read(evt.target?.result, { type: 'array' }), file.name);
        setLido(r);
        if (r.utDetectada) escolherUt(r.utDetectada);
      } catch (err) {
        setLido(null);
        setErro(err instanceof Error ? err.message : 'Não foi possível ler o arquivo.');
      }
    };
    reader.onerror = () => setErro('Não foi possível ler o arquivo.');
    reader.readAsArrayBuffer(file);
  };

  const utValida = RE_CODIGO_UT.test(ut) && ut.match(RE_CODIGO_UT)?.[0] === ut;

  const publicar = async () => {
    if (!lido) return;
    if (!utValida) return setErro('Informe o código da UT no formato 9.02.0384.020.');
    if (!ehMesValido(mes)) return setErro('Escolha o mês do balancete.');
    setSalvando(true);
    setErro(null);
    const { error } = await supabase.from('balancete_ut').upsert(
      { ut_codigo: ut, mes, ut_nome: nome.trim(), payload: lido.balancete, updated_at: new Date().toISOString() },
      { onConflict: 'ut_codigo,mes' }
    );
    setSalvando(false);
    if (error) {
      const semTabela = error.code === '42P01' || error.code === 'PGRST205';
      setErro(semTabela ? 'A tabela do balancete ainda não foi criada no banco de dados.' : `Não foi possível publicar: ${error.message}`);
      return;
    }
    setOk(`Balancete de ${nome || ut} publicado em ${rotuloMes(mes)}.`);
    setLido(null);
    setArquivo('');
    onPublicado(ut, mes);
  };

  const rl = lido ? acharResumo(lido.balancete.linhas, 'total receitas liquidas') : undefined;
  const mb = lido ? acharResumo(lido.balancete.linhas, 'total margem bruta - com') : undefined;

  return (
    <section className="bg-card rounded-2xl border border-border p-5 md:p-6 space-y-5" aria-label="Importar balancete">
      <div className="flex items-start justify-between gap-4">
        <div>
          <h2 className="text-lg font-bold tracking-tight">Importar balancete</h2>
          <p className="text-sm text-muted-foreground">
            Exporte do SIG+ (Balancete, Contas: Novo Plano) uma UT por arquivo. Importar de novo a mesma UT e mês substitui o anterior.
          </p>
        </div>
        <button type="button" onClick={onFechar} aria-label="Fechar importação" className="p-2 rounded-lg hover:bg-accent text-muted-foreground">
          <X className="w-4 h-4" />
        </button>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] gap-5">
        <label className="relative rounded-xl border-2 border-dashed border-input hover:border-brand transition-colors p-6 flex flex-col items-center justify-center text-center cursor-pointer min-h-[150px]">
          <input type="file" accept=".xlsx,.xls" onChange={carregar} className="absolute inset-0 opacity-0 cursor-pointer" />
          {arquivo ? (
            <>
              <FileSpreadsheet className="w-8 h-8 text-emerald-600 mb-2" />
              <span className="text-sm font-semibold break-all">{arquivo}</span>
              {lido && <span className="text-xs text-muted-foreground mt-1">{lido.contas} contas lidas</span>}
            </>
          ) : (
            <>
              <Upload className="w-8 h-8 text-muted-foreground mb-2" />
              <span className="text-sm font-semibold">Escolher planilha do balancete</span>
              <span className="text-xs text-muted-foreground mt-1">.xlsx ou .xls</span>
            </>
          )}
        </label>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 content-start">
          {utsCoordenador ? (
            <label className="block sm:col-span-2">
              <span className="text-sm font-semibold">UT</span>
              <select
                value={ut}
                onChange={(e) => escolherUt(e.target.value)}
                className="mt-2 block w-full h-10 px-3 rounded-xl border border-input bg-background text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
              >
                {utsCoordenador.map((u) => (
                  <option key={u.codigo} value={u.codigo}>
                    {u.codigo} · {u.nome}
                  </option>
                ))}
              </select>
            </label>
          ) : (
          <label className="block sm:col-span-2">
            <span className="text-sm font-semibold">UT</span>
            <input
              list="uts-conhecidas"
              value={ut}
              onChange={(e) => escolherUt(e.target.value)}
              placeholder="Código, ex.: 9.02.0384.020"
              className="mt-2 block w-full h-10 px-3 rounded-xl border border-input bg-background text-sm font-semibold tabular-nums focus:outline-none focus:ring-2 focus:ring-ring"
            />
            <datalist id="uts-conhecidas">
              {utsConhecidas.map((u) => (
                <option key={u.codigo} value={u.codigo}>{u.nome}</option>
              ))}
            </datalist>
          </label>
          )}
          <label className="block">
            <span className="text-sm font-semibold">Nome da UT</span>
            <input
              value={nome}
              readOnly={!!utsCoordenador}
              onChange={(e) => setNome(e.target.value)}
              placeholder="JOHNSON & JOHNSON OBRAS - MF-SJC"
              className="mt-2 block w-full h-10 px-3 rounded-xl border border-input bg-background text-sm focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>
          <label className="block">
            <span className="text-sm font-semibold">Mês</span>
            <input
              type="month"
              value={mes}
              onChange={(e) => setMes(e.target.value)}
              className="mt-2 block w-full h-10 px-3 rounded-xl border border-input bg-background text-sm font-semibold focus:outline-none focus:ring-2 focus:ring-ring"
            />
          </label>

          {lido && rl && mb && (
            <p className="sm:col-span-2 text-xs text-muted-foreground">
              Conferência: receita líquida real de <strong className="text-foreground">{fmtMoeda(valor(rl, 'realMes'))}</strong> e
              margem bruta real de <strong className="text-foreground">{fmtMoeda(valor(mb, 'realMes'))}</strong> no mês.
            </p>
          )}

          <div className="sm:col-span-2 flex items-center gap-3">
            <button
              type="button"
              onClick={publicar}
              disabled={!lido || salvando}
              className="px-5 py-2.5 rounded-xl text-sm font-bold bg-primary text-primary-foreground hover:opacity-90 disabled:opacity-40 disabled:cursor-not-allowed flex items-center gap-2"
            >
              {salvando && <Loader2 className="w-4 h-4 animate-spin" />}
              Publicar balancete
            </button>
          </div>
        </div>
      </div>

      {erro && (
        <div role="alert" className="bg-red-500/10 border border-red-500/20 text-red-600 dark:text-red-400 font-medium p-3 rounded-xl flex items-start gap-2 text-sm">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{erro}</span>
        </div>
      )}
      {ok && (
        <div role="status" className="bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 font-semibold p-3 rounded-xl flex items-center gap-2 text-sm">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{ok}</span>
        </div>
      )}
    </section>
  );
};

export default ImportarBalancete;
