import { ProviderError, type Provider, type ProviderOptions, type ToolCall, type Turn } from './types';

/* Format Chat Completions : OpenAI, Gemini (point d'accès compatible) et les serveurs compatibles. */
const BASES = { openai: 'https://api.openai.com/v1', gemini: 'https://generativelanguage.googleapis.com/v1beta/openai' };
const MAX_STREAM = 8 * 1024 * 1024;

/** Les champs inconnus (signatures de Gemini, par exemple) sont conservés et renvoyés tels quels. */
type RawCall = { index?: number; id?: string; type?: string; function?: { name?: string; arguments?: string } } & Record<string, unknown>;
interface Chunk { choices?: { delta?: { content?: string | null; tool_calls?: RawCall[] }; finish_reason?: string | null }[]; usage?: { total_tokens?: number } | null; error?: { message?: string } }

export function openaiProvider({ kind, apiKey, model, baseUrl, fetch }: ProviderOptions): Provider {
  const base = kind === 'openai' || kind === 'gemini' ? BASES[kind] : baseUrl;
  const call = async (path: string, init: RequestInit = {}) => {
    const res = await fetch(`${base}${path}`, { ...init, headers: { ...(apiKey && { authorization: `Bearer ${apiKey}` }), ...(init.body ? { 'content-type': 'application/json' } : {}) } }).catch((e: unknown) => {
      if (e instanceof Error && 'statusCode' in e) throw e;
      throw new ProviderError(502, e instanceof Error ? (e.cause instanceof Error ? e.cause.message : e.message) : String(e));
    });
    if (!res.ok) {
      const body = (await res.text().catch(() => '')).slice(0, 2000);
      let reason = body;
      try {
        const json = JSON.parse(body) as { error?: { message?: string } } | { error?: { message?: string } }[];
        reason = (Array.isArray(json) ? json[0] : json)?.error?.message ?? body;
      } catch { /* pas du JSON */ }
      throw new ProviderError(res.status, reason.slice(0, 500) || res.statusText);
    }
    return res;
  };

  return {
    userMessage: (text) => ({ role: 'user', content: text }),
    toolResults: (results) => results.map((r) => ({ role: 'tool', tool_call_id: r.id, content: r.content })),
    async run({ system, messages, tools, onText, signal }) {
      const res = await call('/chat/completions', {
        method: 'POST',
        signal,
        body: JSON.stringify({
          model,
          stream: true,
          stream_options: { include_usage: true },
          messages: [{ role: 'system', content: system }, ...messages],
          ...(tools.length ? { tools: tools.map((t) => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } })) } : {}),
        }),
      });
      let text = '';
      let finish = '';
      let tokens = 0;
      let size = 0;
      const calls: RawCall[] = [];
      const read = (line: string) => {
        if (!line.startsWith('data:')) return;
        const data = line.slice(5).trim();
        if (!data || data === '[DONE]') return;
        const chunk = JSON.parse(data) as Chunk;
        if (chunk.error) throw new ProviderError(502, chunk.error.message ?? '');
        if (chunk.usage?.total_tokens) tokens = chunk.usage.total_tokens;
        const choice = chunk.choices?.[0];
        if (!choice) return;
        if (choice.delta?.content) {
          text += choice.delta.content;
          onText(choice.delta.content);
        }
        for (const [n, part] of (choice.delta?.tool_calls ?? []).entries()) {
          const { index, function: fn, ...rest } = part;
          // Certains serveurs omettent `index` : un nouvel identifiant marque alors un nouvel appel.
          const at = index ?? (part.id ? calls.length : Math.max(0, calls.length - 1) + n);
          const prev = (calls[at] ??= { type: 'function', function: { name: '', arguments: '' } });
          Object.assign(prev, rest);
          if (fn?.name) prev.function!.name = fn.name;
          prev.function!.arguments += fn?.arguments ?? '';
        }
        if (choice.finish_reason) finish = choice.finish_reason;
      };
      const decoder = new TextDecoder();
      let buffer = '';
      for await (const bytes of res.body as unknown as AsyncIterable<Uint8Array>) {
        size += bytes.length;
        if (size > MAX_STREAM) throw new ProviderError(502, 'Réponse trop volumineuse');
        buffer += decoder.decode(bytes, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop()!;
        lines.forEach(read);
      }
      read(buffer);

      const found = calls.filter(Boolean).map((c, n) => ({ ...c, id: c.id || `call_${Date.now()}_${n}` }));
      const stop: Turn['stop'] = finish === 'length' ? 'length' : finish === 'content_filter' ? 'refusal' : found.length ? 'tools' : finish ? 'end' : 'length';
      const parsed: ToolCall[] = found.map((c) => {
        let input: unknown;
        try {
          input = JSON.parse(c.function!.arguments || '{}');
        } catch { /* la validation de l'outil le signalera au modèle */ }
        return { id: c.id, name: c.function!.name!, input };
      });
      const keep = (stop === 'tools' || stop === 'end') && (text || found.length);
      return {
        text,
        calls: stop === 'tools' ? parsed : [],
        message: keep ? { role: 'assistant', content: text || null, ...(found.length ? { tool_calls: found } : {}) } : undefined,
        // Sans compte du fournisseur, une estimation : la limite de partage doit avancer quand même.
        tokens: tokens || Math.ceil((JSON.stringify(messages).length + system.length + size / 4) / 4),
        stop,
      };
    },
    async listModels() {
      const json = (await (await call('/models')).json()) as { data?: { id?: unknown }[] };
      return (json.data ?? []).flatMap((m) => (typeof m.id === 'string' ? [m.id.replace(/^models\//, '')] : [])).sort();
    },
  };
}
