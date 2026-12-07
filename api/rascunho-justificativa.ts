/**
 * Agente que escreve o rascunho da justificativa de uma UT no fechamento.
 *
 * Recebe o contexto montado na tela do Balancete (src/lib/justificativaIA.ts):
 * justificativas dos meses anteriores, números do fechamento e do balancete e
 * as anotações do coordenador. Confere o login no Supabase e se o usuário
 * é admin, e pede o texto ao modelo pelo Vercel AI Gateway (autenticação OIDC
 * do próprio deploy na Vercel; localmente, AI_GATEWAY_API_KEY).
 */
import { generateText } from 'ai';
import { createClient } from '@supabase/supabase-js';

// Modelo do plano grátis do AI Gateway (lista em vercel.com/ai-gateway/models?freeTier=true)
const MODELO = process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash';
const MAX_CONTEXTO = 60_000;

const INSTRUCOES = `Você ajuda a Manserv (facilities: manutenção predial, limpeza, utilidades, serviços) a escrever a justificativa do fechamento mensal de uma UT (unidade de trabalho, um contrato com um cliente). A justificativa vai para o campo "Fatos Relevantes no Real" da planilha de fechamento, lida pela diretoria regional.

Como ler os números:
- Valores em reais. No balancete, receitas são positivas e despesas negativas.
- Diferença = Real − Orçado. Diferença positiva ajuda a margem; negativa pesa. Numa despesa, real -6.551 contra orçado -5.063 é um gasto 1.488 maior que o previsto.
- %MB é a margem bruta sobre a receita líquida. A meta de %MB vem nos dados.
- Receita orçada com real zero (ou muito abaixo) quer dizer que a UT não faturou o previsto no mês: medição não emitida, não aprovada pelo cliente ou faturada em outro mês. Diga que não faturou e deixe o motivo para o coordenador confirmar.
- Despesa sem orçamento (orçado 0) é gasto não previsto. Despesa orçada com real zero pode ser custo que ainda não foi lançado ou provisionado no sistema da Manserv; aponte como ponto de atenção, sem afirmar a causa.
- Contas de reclassificação podem se compensar (por exemplo, "receitas faturadas - boletim de medição" negativa e "serviços prestados" positiva com o mesmo valor). Olhe o efeito líquido antes de chamar algo de problema.

Como escrever:
- Português do Brasil, tom profissional e direto, como um coordenador de operação escreveria.
- Siga o formato, o tamanho e o jeito das justificativas dos meses anteriores da mesma UT, quando houver: elas mostram como essa UT costuma ser explicada e a história dos últimos meses (problemas que continuam, que foram resolvidos, que se repetem). Se não houver histórico, escreva de 3 a 6 frases curtas ou tópicos com hífen.
- Comece pelo resultado (%MB real contra orçado e meta, ou margem acima/abaixo do orçado) e explique os 2 a 4 desvios que mais pesaram, com os valores orçado e real das contas.
- Use as anotações do coordenador como verdade sobre a operação e incorpore o que ele disser.
- Não invente causas operacionais (atestados, horas extras, pedidos do cliente, reajustes) que não estejam nas anotações ou no histórico. Onde a causa não estiver nos dados, deixe um marcador curto para o coordenador completar, no formato [coordenador: explicar o motivo do ...].
- Texto puro, sem markdown, sem negrito, sem título, sem saudação. Máximo de 1.200 caracteres.
- Responda só com o texto da justificativa.`;

const json = (status: number, body: unknown) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8' } });

export async function POST(request: Request): Promise<Response> {
  const url = process.env.VITE_SUPABASE_URL || process.env.SUPABASE_URL;
  const anon = process.env.VITE_SUPABASE_ANON_KEY || process.env.SUPABASE_ANON_KEY;
  if (!url || !anon) return json(500, { erro: 'Supabase não configurado no servidor.' });

  const token = request.headers.get('authorization')?.replace(/^Bearer\s+/i, '').trim();
  if (!token) return json(401, { erro: 'Faça login para usar o agente.' });

  const bruto = await request.text();
  if (bruto.length > MAX_CONTEXTO) return json(413, { erro: 'Dados demais para o agente.' });
  let contexto: { ut?: { codigo?: unknown }; contextoCoordenador?: unknown; rascunhoAtual?: unknown };
  try {
    contexto = JSON.parse(bruto).contexto;
  } catch {
    return json(400, { erro: 'Pedido inválido.' });
  }
  const utCodigo = typeof contexto?.ut?.codigo === 'string' ? contexto.ut.codigo : '';
  if (!utCodigo) return json(400, { erro: 'UT não informada.' });

  // Cliente com o token do usuário: as regras de acesso (RLS) do banco valem aqui
  const sb = createClient(url, anon, {
    global: { headers: { Authorization: `Bearer ${token}` } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data: u, error: errUser } = await sb.auth.getUser(token);
  if (errUser || !u.user) return json(401, { erro: 'Sessão expirada. Entre de novo.' });

  // O agente é só do admin (cada rascunho gasta créditos do AI Gateway)
  const { data: perfil } = await sb.from('perfis').select('papel').eq('user_id', u.user.id).maybeSingle();
  if (perfil?.papel !== 'admin') return json(403, { erro: 'Só o administrador pode gerar rascunho com IA.' });

  const { contextoCoordenador, rascunhoAtual, ...dados } = contexto as Record<string, unknown>;
  const prompt = [
    'Dados da UT no mês (JSON):',
    JSON.stringify(dados, null, 1),
    '',
    'Anotações do coordenador sobre a operação:',
    typeof contextoCoordenador === 'string' && contextoCoordenador.trim() ? contextoCoordenador.trim() : '(nenhuma)',
    ...(typeof rascunhoAtual === 'string' && rascunhoAtual.trim()
      ? ['', 'Rascunho atual (aproveite o que estiver certo e melhore):', rascunhoAtual.trim()]
      : []),
    '',
    'Escreva a justificativa do mês.',
  ].join('\n');

  try {
    const { text } = await generateText({
      model: MODELO,
      instructions: INSTRUCOES,
      prompt,
      // Raciocínio curto para ler os números; o limite cobre o raciocínio e o texto
      reasoning: 'low',
      maxOutputTokens: 3000,
      temperature: 0.3,
    });
    const texto = text
      .replace(/\*\*(.+?)\*\*/g, '$1')
      .replace(/^#+\s*/gm, '')
      .trim()
      .slice(0, 4000);
    if (!texto) return json(502, { erro: 'O agente não devolveu texto. Tente de novo.' });
    return json(200, { texto });
  } catch (err) {
    console.error('Erro no AI Gateway:', err);
    // Só o admin chega aqui: devolve também a mensagem original do AI Gateway
    const msg = err instanceof Error ? err.message : String(err);
    const status = (err as { statusCode?: unknown })?.statusCode;
    const detalhe = `${typeof status === 'number' ? `HTTP ${status}: ` : ''}${msg}`.replace(/\s+/g, ' ').trim().slice(0, 600);
    if (/credit card|card on file|verify/i.test(msg)) {
      return json(402, { erro: 'O AI Gateway pede a verificação do cartão na Vercel para liberar o crédito grátis.', detalhe });
    }
    if (/credit|budget|quota|payment|insufficient/i.test(msg)) {
      return json(402, { erro: 'Sem créditos no AI Gateway da Vercel.', detalhe });
    }
    if (/auth|oidc|api key|unauthorized|401/i.test(msg)) {
      return json(500, { erro: 'O AI Gateway não aceitou a autenticação deste projeto na Vercel.', detalhe });
    }
    return json(502, { erro: 'O agente não respondeu agora. Tente de novo em instantes.', detalhe });
  }
}
