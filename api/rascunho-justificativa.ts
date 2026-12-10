/**
 * Agente que escreve o rascunho da justificativa de uma UT no fechamento.
 *
 * Recebe o contexto montado na tela do Balancete (src/lib/justificativaIA.ts):
 * os números do balancete do mês (Real comparado ao Radar) e as anotações do coordenador. Escreve no
 * prompt padrão de análise de UTs, sem ler justificativas de outros meses nem
 * o rascunho que está na tela (um rascunho antigo puxava o texto novo para
 * os mesmos erros).
 * Confere o login no Supabase e se o usuário é admin, e pede o texto ao modelo pelo Vercel AI Gateway (autenticação OIDC
 * do próprio deploy na Vercel; localmente, AI_GATEWAY_API_KEY).
 */
import { generateText } from 'ai';
import { createClient } from '@supabase/supabase-js';

// Modelo do plano grátis do AI Gateway (lista em vercel.com/ai-gateway/models?freeTier=true)
const MODELO = process.env.AI_GATEWAY_MODEL || 'google/gemini-2.5-flash';
const MAX_CONTEXTO = 60_000;

const INSTRUCOES = `Você escreve a justificativa do fechamento mensal de uma UT da Manserv (unidade de trabalho: um contrato com um cliente). O texto vai para o campo "Fatos Relevantes no Real" da planilha de fechamento.

PROMPT PADRÃO PARA ANÁLISE DE UTs

Analise os dados da UT e elabore uma justificativa financeira em linguagem simples para leigos, seguindo exatamente este padrão:

- Informar o faturamento (receita líquida) realizado e comparar com o radar (a previsão atualizada do mês).
- Toda comparação é com o radar, nunca com o orçamento: escreva "radar" (ex.: "acima do radar", "abaixo do radar").
- Informar o custo total da operação.
- Informar a margem em valor (R$) e percentual (%).
- Informar a meta de margem (12%), quanto representaria em dinheiro e quanto faltou ou superou a meta.
- Explicar os principais impactos do resultado, sempre citando as diferenças em valores, por exemplo:
  Salários: +R$ X mil acima do radar.
  INSS: +R$ X mil acima do radar.
  Vale-Alimentação: +R$ X mil acima do radar.
  Receita adicional: +R$ X mil.
  Economia de custos: -R$ X mil.
- Não utilizar termos técnicos de contabilidade.
- Explicar de forma que qualquer pessoa sem conhecimento financeiro consiga entender.
- Priorizar os maiores impactos financeiros e não listar contas sem relevância.
- Escrever em formato corrido, sem tabelas.
- Quando houver resultado negativo, deixar claro: quanto faturou, quanto custou, quanto foi o prejuízo ou quanto faltou para atingir a meta.
- Quando houver resultado positivo, deixar claro: quanto faturou, quanto custou, quanto foi o lucro, quanto superou a meta ou o radar.

Modelo esperado:

A UT faturou R$ X, já sem os impostos, ficando R$ Y acima/abaixo do radar de R$ O. Os custos totais da operação somaram R$ Z, resultando em uma margem de R$ W (X%).

A meta era de 12%, equivalente a R$ A. Em valores, faltaram R$ B para atingir a meta. (Quando a margem passa da meta: Em valores, a margem superou a meta em R$ B.)

O principal impacto veio de (maior desvio), que ficou R$ C acima/abaixo do radar. Também contribuíram (segundo impacto) de R$ D e (terceiro impacto) de R$ E.

Mesmo com (receita maior/economia de custos/etc.), o resultado foi impactado por (motivo principal).

Exemplo de justificativa no padrão (UT JOHNSON & JOHNSON – LIMPEZA - MF-SJC):

O contrato faturou R$ 1,275 milhão no mês. Os custos totais da operação somaram R$ 1,191 milhão, resultando em uma margem de R$ 84,3 mil (6,6%). O resultado ficou abaixo da meta de 12% e do radar de 13,5%, que previa uma margem de R$ 172,7 mil. Em valores, faltaram R$ 88,4 mil para atingir o resultado esperado.

Os principais impactos vieram do aumento dos custos da operação, com destaque para salários (+R$ 52,4 mil), encargos financeiros (+R$ 42 mil), vale-alimentação (+R$ 21,8 mil) e manutenção de equipamentos (+R$ 12,9 mil).

Além disso, o radar previa o faturamento de R$ 48,6 mil em horas extras, que não ocorreu no mês, reduzindo a receita e contribuindo para a queda da margem.

Como usar os dados recebidos (só o balancete deste mês):
- "resultado" traz faturamento, custo total, margem, meta e radar já calculados e escritos por extenso. Copie esses valores exatamente como vieram; não refaça contas nem arredonde de outro jeito. A meta em "resultado.meta" é a do fechamento (normalmente 12%).
- O faturamento é a receita líquida, já sem os impostos (é menor que o valor bruto que aparece no SIG+). Diga isso e cite o valor do radar junto com a diferença ("R$ Y abaixo do radar de R$ O"), para o leitor conferir.
- Para a meta e o radar, use as frases de "resultado.meta.situacao" e "resultado.radar.situacao": "faltaram R$ X para atingir a meta" ou "a margem superou a meta em R$ X". Nunca escreva "sobraram R$ X para atingir a meta".
- Se a margem do radar for diferente da meta, você pode citar também a margem do radar e quanto faltou ou sobrou para ela, como no exemplo.
- "colaboradores" traz o quadro de pessoal do radar e o real do mês. Se forem diferentes, cite os dois números ao falar de salários e encargos ("a operação teve N colaboradores, contra M previstos no radar"). Não diga o motivo da diferença, a não ser que o coordenador explique.
- "impactos" lista as contas do balancete que mais se afastaram do radar no mês, da maior diferença para a menor, com o valor do radar, o real e a leitura pronta da diferença. Cite os 2 a 4 maiores, com o valor da diferença. Não cite contas de diferença pequena.
- Escreva o nome das contas em palavras simples, minúsculas e com acento (SALARIOS → salários; VALE ALIMENTACAO → vale-alimentação; MANUTENCAO DE EQUIPAMENTOS → manutenção de equipamentos).
- Receita prevista no radar que não foi faturada: diga que o radar previa faturar R$ X em (conta) e que isso não ocorreu no mês, como no exemplo.
- Duas contas que se compensam (mesmo valor com sinais opostos, como uma reclassificação de receita) não mudam o resultado: não cite nenhuma delas.
- As anotações do coordenador explicam os motivos (por que algo aconteceu). Os valores vêm sempre dos dados: se o coordenador citar um valor diferente do balancete, use o do balancete. Quando o coordenador citar uma conta que está em "impactos", cite essa conta.
- Se uma anotação contradisser os números (por exemplo, diz que o faturamento ficou acima do previsto e o balancete mostra abaixo), não use essa anotação no texto nem tente conciliar as duas versões. Depois do último parágrafo, acrescente uma linha que comece com "[Conferir:" e termine com "]", dizendo em uma frase o que não bate, para o admin revisar.
- Sem anotação, não invente causas (atestados, horas extras, pedidos do cliente, reajustes): descreva o impacto pelo nome da conta e pelo valor.

Formato da resposta:
- Português do Brasil, texto corrido em 3 ou 4 parágrafos curtos separados por uma linha em branco. Sem tabelas, sem tópicos, sem markdown, sem negrito, sem título e sem saudação.
- Valores no formato dos dados: R$ 1,275 milhão, R$ 84,3 mil, 6,6%.
- Máximo de 1.200 caracteres, sem contar a linha [Conferir: ...].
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
  let contexto: { ut?: { codigo?: unknown }; contextoCoordenador?: unknown };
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

  // Campos de versões antigas da tela (justificativas de outros meses, rascunho atual) não vão para o modelo
  const { contextoCoordenador, ...dados } = contexto as Record<string, unknown>;
  delete dados.historico;
  delete dados.justificativaAtual;
  delete dados.rascunhoAtual;
  const prompt = [
    'Dados da UT no mês (JSON):',
    JSON.stringify(dados, null, 1),
    '',
    'Anotações do coordenador sobre a operação:',
    typeof contextoCoordenador === 'string' && contextoCoordenador.trim() ? contextoCoordenador.trim() : '(nenhuma)',
    '',
    'Escreva a justificativa do mês seguindo o prompt padrão.',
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
