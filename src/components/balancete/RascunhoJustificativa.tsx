import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Loader2, MessageSquareText, Save, Send, Sparkles } from 'lucide-react';
import { supabase } from '../../lib/supabase';
import { useAuth } from '../../context/AuthContext';
import { useFechamento } from '../../context/FechamentoContext';
import { montarContexto } from '../../lib/justificativaIA';
import { rotuloMes } from '../../lib/fechamento';
import type { ContaArvore, LinhaBalancete } from '../../types/balancete.types';
import type { UT } from '../../types/fechamento.types';

const LIMITE = 4000;

interface Salvo {
  texto: string;
  contexto: string;
  nome: string;
  em: string;
}

interface Aviso {
  tipo: 'ok' | 'erro';
  texto: string;
}

/**
 * Rascunho da justificativa da UT no mês: admin e coordenador escrevem e
 * salvam o mesmo rascunho (com ajuda do agente); só o admin envia o texto
 * para o fechamento.
 */
const RascunhoJustificativa: React.FC<{
  utCodigo: string;
  utNome: string;
  mes: string;
  linhas: LinhaBalancete[];
  arvore: ContaArvore[];
  /** Linha da UT no fechamento do mês, se ela estiver lá */
  utFechamento: UT | undefined;
}> = ({ utCodigo, utNome, mes, linhas, arvore, utFechamento }) => {
  const { session, isAdmin, veTudo } = useAuth();
  const { meses, salvarJustificativa } = useFechamento();
  const [texto, setTexto] = useState('');
  const [contexto, setContexto] = useState('');
  const [salvo, setSalvo] = useState<Salvo | null>(null);
  const [carregando, setCarregando] = useState(true);
  const [semTabela, setSemTabela] = useState(false);
  const [ocupado, setOcupado] = useState<'gerar' | 'salvar' | 'enviar' | null>(null);
  const [aviso, setAviso] = useState<Aviso | null>(null);

  useEffect(() => {
    let cancelado = false;
    setCarregando(true);
    setAviso(null);
    supabase
      .from('justificativa_rascunho')
      .select('texto, contexto, atualizado_nome, updated_at')
      .eq('ut_codigo', utCodigo)
      .eq('mes', mes)
      .maybeSingle()
      .then(({ data, error }) => {
        if (cancelado) return;
        setSemTabela(!!error && (error.code === '42P01' || error.code === 'PGRST205'));
        const s = data ? { texto: data.texto, contexto: data.contexto, nome: data.atualizado_nome, em: data.updated_at } : null;
        setSalvo(s);
        setTexto(s?.texto ?? '');
        setContexto(s?.contexto ?? '');
        setCarregando(false);
      });
    return () => {
      cancelado = true;
    };
  }, [utCodigo, mes]);

  const mudou = texto !== (salvo?.texto ?? '') || contexto !== (salvo?.contexto ?? '');
  const noFechamento = utFechamento?.justificativa.trim() ?? '';
  const igualAoFechamento = !!texto.trim() && texto.trim() === noFechamento;

  const salvar = async (): Promise<boolean> => {
    setOcupado('salvar');
    const { data, error } = await supabase
      .from('justificativa_rascunho')
      .upsert({ ut_codigo: utCodigo, mes, texto, contexto }, { onConflict: 'ut_codigo,mes' })
      .select('texto, contexto, atualizado_nome, updated_at')
      .single();
    setOcupado(null);
    if (error) {
      setAviso({ tipo: 'erro', texto: `Não consegui salvar o rascunho: ${error.message}` });
      return false;
    }
    setSalvo({ texto: data.texto, contexto: data.contexto, nome: data.atualizado_nome, em: data.updated_at });
    setAviso({ tipo: 'ok', texto: 'Rascunho salvo.' });
    return true;
  };

  const gerar = async () => {
    if (texto.trim() && !window.confirm('O agente vai trocar o rascunho atual por um novo, escrito a partir do balancete e das anotações. Continuar?')) return;
    setOcupado('gerar');
    setAviso(null);
    try {
      const r = await fetch('/api/rascunho-justificativa', {
        method: 'POST',
        headers: { 'content-type': 'application/json', authorization: `Bearer ${session?.access_token ?? ''}` },
        body: JSON.stringify({
          contexto: montarContexto({ utCodigo, utNome, mes, meses, linhas, arvore, contextoCoordenador: contexto }),
        }),
      });
      const corpo = (r.headers.get('content-type') ?? '').includes('application/json') ? await r.json() : null;
      if (!corpo) throw new Error('O agente só funciona no site publicado na Vercel.');
      if (!r.ok) {
        const base = corpo.erro ?? 'O agente não respondeu.';
        throw new Error(corpo.detalhe ? `${base} Mensagem do AI Gateway: ${corpo.detalhe}` : base);
      }
      setTexto(String(corpo.texto ?? '').slice(0, LIMITE));
      setAviso({ tipo: 'ok', texto: 'Rascunho gerado. Revise e salve.' });
    } catch (err) {
      setAviso({ tipo: 'erro', texto: err instanceof Error ? err.message : 'O agente não respondeu.' });
    } finally {
      setOcupado(null);
    }
  };

  const enviar = async () => {
    if (!utFechamento) return;
    const msg = noFechamento
      ? `Substituir a justificativa de ${utNome} no fechamento de ${rotuloMes(mes)} por este rascunho?`
      : `Enviar este rascunho como justificativa de ${utNome} no fechamento de ${rotuloMes(mes)}?`;
    if (!window.confirm(msg)) return;
    if (mudou && !(await salvar())) return;
    setOcupado('enviar');
    const r = await salvarJustificativa(mes, utFechamento.descricao, texto);
    setOcupado(null);
    setAviso(r.ok ? { tipo: 'ok', texto: 'Justificativa enviada para o fechamento.' } : { tipo: 'erro', texto: r.erro ?? 'Não consegui enviar.' });
  };

  const campo =
    'mt-1.5 block w-full rounded-xl border border-input bg-background px-3 py-2.5 text-sm leading-relaxed focus:outline-none focus:ring-2 focus:ring-ring resize-y disabled:opacity-60';

  return (
    <section className="bg-card rounded-2xl border border-border p-5 md:p-6 space-y-4" aria-label="Justificativa do fechamento">
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-2">
        <div>
          <h3 className="text-base font-bold flex items-center gap-2">
            <MessageSquareText className="w-5 h-5" />
            Justificativa de {rotuloMes(mes)}
          </h3>
          <p className="text-sm text-muted-foreground mt-1">
            {isAdmin
              ? 'O agente lê este balancete e escreve o rascunho no prompt padrão: faturamento, custos, margem, meta de 12% e os maiores impactos. Os motivos vêm da área do coordenador; os valores, sempre do balancete.'
              : veTudo
              ? 'Revise e ajuste o rascunho do coordenador ou do agente. Embaixo aparece quem salvou por último.'
              : 'Escreva o rascunho e conte na área do coordenador o que aconteceu na operação. O administrador revisa e envia para o fechamento.'}
          </p>
        </div>
        {utFechamento && (
          <Link to="/" className="text-xs font-semibold text-muted-foreground hover:text-foreground underline underline-offset-4 whitespace-nowrap">
            Ver no fechamento
          </Link>
        )}
      </div>

      {noFechamento && (
        <div className="rounded-xl bg-muted/60 p-4">
          <p className="text-xs font-semibold text-muted-foreground mb-1">No fechamento hoje</p>
          <p className="text-sm leading-relaxed whitespace-pre-line max-w-[90ch]">{noFechamento}</p>
        </div>
      )}

      {semTabela ? (
        <p className="text-sm text-muted-foreground">O rascunho ainda não foi habilitado no banco de dados.</p>
      ) : carregando ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground py-6">
          <Loader2 className="w-4 h-4 animate-spin" /> Carregando rascunho
        </div>
      ) : (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1.6fr)_minmax(0,1fr)] gap-4">
            <label className="block">
              <span className="text-sm font-semibold">Rascunho</span>
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value.slice(0, LIMITE))}
                rows={9}
                disabled={!!ocupado}
                placeholder={isAdmin ? 'Escreva aqui ou clique em Gerar rascunho com IA.' : 'Escreva aqui a justificativa do mês.'}
                className={campo}
              />
              <span className="mt-1 block text-xs text-muted-foreground text-right tabular-nums">
                {texto.length.toLocaleString('pt-BR')} / {LIMITE.toLocaleString('pt-BR')}
              </span>
            </label>
            <div className="flex flex-col">
              <label className="block">
                <span className="text-sm font-semibold">Área do coordenador (rascunho)</span>
                <textarea
                  value={contexto}
                  onChange={(e) => setContexto(e.target.value.slice(0, LIMITE))}
                  rows={6}
                  disabled={!!ocupado}
                  placeholder="Ex.: medição de novembro foi aprovada só em dezembro; dois atestados longos na equipe; cliente pediu reforço no fim de semana."
                  className={campo}
                />
              </label>
              <p className="mt-1 text-xs text-muted-foreground">
                {isAdmin
                  ? 'Vai junto para o agente e fica salvo com o rascunho. Se algo aqui não bater com o balancete, vale o balancete.'
                  : veTudo
                  ? 'Anotações do coordenador; ficam salvas com o rascunho.'
                  : 'Fica salvo com o rascunho e ajuda o administrador a fechar o texto.'}
              </p>
              {isAdmin && (
              <button
                type="button"
                onClick={gerar}
                disabled={!!ocupado}
                className="mt-3 h-11 px-4 rounded-xl bg-brand text-brand-foreground font-bold text-sm flex items-center justify-center gap-2 hover:opacity-90 disabled:opacity-50"
              >
                {ocupado === 'gerar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                {ocupado === 'gerar' ? 'Escrevendo rascunho' : texto.trim() ? 'Gerar novo rascunho com IA' : 'Gerar rascunho com IA'}
              </button>
              )}
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
            <p className="text-xs text-muted-foreground" role="status">
              {aviso ? (
                <span className={aviso.tipo === 'erro' ? 'text-red-600 dark:text-red-400 font-medium' : 'text-emerald-700 dark:text-emerald-400 font-medium'}>
                  {aviso.texto}
                </span>
              ) : mudou ? (
                'Alterações não salvas.'
              ) : salvo ? (
                `Salvo${salvo.nome ? ` por ${salvo.nome}` : ''} em ${new Date(salvo.em).toLocaleDateString('pt-BR')} às ${new Date(salvo.em).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}.`
              ) : (
                'Nenhum rascunho salvo para este mês.'
              )}
            </p>
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={salvar}
                disabled={!!ocupado || !mudou}
                className="h-11 px-4 rounded-xl border border-border font-bold text-sm flex items-center gap-2 hover:bg-accent disabled:opacity-50"
              >
                {ocupado === 'salvar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
                Salvar rascunho
              </button>
              {veTudo && (
                <button
                  type="button"
                  onClick={enviar}
                  disabled={!!ocupado || !texto.trim() || !utFechamento || igualAoFechamento}
                  title={!utFechamento ? `Esta UT não está no fechamento de ${rotuloMes(mes)}.` : igualAoFechamento ? 'O fechamento já tem este texto.' : undefined}
                  className="h-11 px-4 rounded-xl bg-primary text-primary-foreground font-bold text-sm flex items-center gap-2 hover:opacity-90 disabled:opacity-50"
                >
                  {ocupado === 'enviar' ? <Loader2 className="w-4 h-4 animate-spin" /> : <Send className="w-4 h-4" />}
                  Enviar para o fechamento
                </button>
              )}
            </div>
          </div>
        </>
      )}
    </section>
  );
};

export default RascunhoJustificativa;
