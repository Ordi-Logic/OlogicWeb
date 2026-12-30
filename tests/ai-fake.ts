/* Faux fournisseurs d'IA : des réponses écrites d'avance, au format de chacun, et les demandes reçues. */
export interface FakeTurn { text?: string; calls?: { name: string; input: unknown }[]; stop?: string; status?: number; error?: string }
export interface Seen { url: string; headers: Headers; body: { model?: string; messages: { role: string; content: unknown; tool_calls?: unknown }[]; tools?: { name?: string; function?: { name: string } }[]; system?: string; fallbacks?: unknown } }

const sse = (events: string) => new Response(events, { status: 200, headers: { 'content-type': 'text/event-stream' } });
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'x-should-retry': 'false' } });

function anthropic({ text, calls = [], stop }: FakeTurn, n: number) {
  const events: Record<string, unknown>[] = [{ type: 'message_start', message: { id: `msg_${n}`, type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 100, output_tokens: 1 } } }];
  const blocks = [...(text ? [{ start: { type: 'text', text: '' }, delta: { type: 'text_delta', text } }] : []), ...calls.map((c, i) => ({ start: { type: 'tool_use', id: `toolu_${n}_${i}`, name: c.name, input: {} }, delta: { type: 'input_json_delta', partial_json: JSON.stringify(c.input) } }))];
  blocks.forEach((b, index) => events.push({ type: 'content_block_start', index, content_block: b.start }, { type: 'content_block_delta', index, delta: b.delta }, { type: 'content_block_stop', index }));
  events.push({ type: 'message_delta', delta: { stop_reason: stop ?? (calls.length ? 'tool_use' : 'end_turn'), stop_sequence: null }, usage: { output_tokens: 20 } }, { type: 'message_stop' });
  return events.map((e) => `event: ${String(e.type)}\ndata: ${JSON.stringify(e)}\n\n`).join('');
}

function openai({ text, calls = [], stop }: FakeTurn, n: number) {
  const chunks: unknown[] = [];
  if (text) chunks.push({ choices: [{ delta: { content: text } }] });
  calls.forEach((c, index) => {
    const args = JSON.stringify(c.input);
    chunks.push({ choices: [{ delta: { tool_calls: [{ index, id: `call_${n}_${index}`, type: 'function', extra_content: { google: { thought_signature: 'sig' } }, function: { name: c.name, arguments: args.slice(0, 3) } }] } }] });
    chunks.push({ choices: [{ delta: { tool_calls: [{ index, function: { arguments: args.slice(3) } }] } }] });
  });
  chunks.push({ choices: [{ delta: {}, finish_reason: stop ?? (calls.length ? 'tool_calls' : 'stop') }] }, { choices: [], usage: { total_tokens: 120 } });
  return `${chunks.map((c) => `data: ${JSON.stringify(c)}\n\n`).join('')}data: [DONE]\n\n`;
}

/** Chaque demande consomme le tour suivant; une fonction le calcule d'après la demande. */
export function fakeAi() {
  const turns: (FakeTurn | ((seen: Seen) => FakeTurn))[] = [];
  const seen: Seen[] = [];
  const fetch_ = async (input: string | URL | Request, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    const request: Seen = { url, headers: new Headers(init?.headers), body: init?.body ? JSON.parse(String(init.body)) : { messages: [] } };
    seen.push(request);
    if (url.includes('/models')) return json({ data: [{ id: 'models/modele-b', type: 'model' }, { id: 'modele-a', type: 'model' }], has_more: false });
    const next = turns.shift();
    if (!next) return json({ error: { message: 'aucun tour prévu' } }, 500);
    const turn = typeof next === 'function' ? next(request) : next;
    if (turn.status) return json({ type: 'error', error: { type: 'x', message: turn.error } }, turn.status);
    return sse(url.includes('anthropic') ? anthropic(turn, seen.length) : openai(turn, seen.length));
  };
  return { fetch: fetch_ as typeof fetch, turns, seen };
}
