import type { AiEvent, Lang, Page } from '@ologic/shared';
import { QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { hasRole, type PublicUser, type Role } from '@ologic/shared';
import { lang, tr } from './i18n';

export interface ErrorDetails { version?: number; totp?: boolean; updatedAt?: string }

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: ErrorDetails) {
    super(message);
  }
}

async function call<T>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(url, { method, body: body === undefined ? undefined : isForm ? body : JSON.stringify(body), headers: { 'accept-language': lang, ...(body === undefined || isForm ? {} : { 'content-type': 'application/json' }) } });
  } catch {
    throw new ApiError(0, tr('Le serveur ne répond pas. Vérifiez votre connexion.'));
  }
  const data = (await res.json().catch(() => ({}))) as { error?: string; details?: ErrorDetails };
  if (!res.ok) {
    // Session expirée : l'écran de connexion prend le relais.
    if (res.status === 401 && !url.startsWith('/api/auth')) void queryClient.invalidateQueries({ queryKey: ['me'] });
    throw new ApiError(res.status, data.error ?? tr('Erreur {status}', { status: res.status }), data.details);
  }
  return data as T;
}
/** Envoie une demande à l'assistant et suit sa réponse, événement par événement. */
export async function streamAi(url: string, body: unknown, onEvent: (e: AiEvent) => void, signal: AbortSignal): Promise<void> {
  const res = await fetch(url, { method: 'POST', body: JSON.stringify(body), headers: { 'accept-language': lang, 'content-type': 'application/json' }, signal });
  if (!res.ok) {
    if (res.status === 401) void queryClient.invalidateQueries({ queryKey: ['me'] });
    const data = (await res.json().catch(() => ({}))) as { error?: string };
    throw new ApiError(res.status, data.error ?? tr('Erreur {status}', { status: res.status }));
  }
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return;
    const parts = (buffer + value).split('\n\n');
    buffer = parts.pop()!;
    for (const part of parts) if (part.startsWith('data: ')) onEvent(JSON.parse(part.slice(6)) as AiEvent);
  }
}

export const api = {
  get: <T>(url: string) => call<T>('GET', url),
  post: <T>(url: string, body: unknown = {}) => call<T>('POST', url, body),
  put: <T>(url: string, body: unknown) => call<T>('PUT', url, body),
  del: <T>(url: string) => call<T>('DELETE', url),
};

export const queryClient = new QueryClient({
  defaultOptions: { queries: { staleTime: 10_000, retry: (n, e) => n < 1 && !(e instanceof ApiError && e.status >= 400 && e.status < 500) } },
});

export interface PageSummary { lang?: Lang; translationOf?: string; restricted: boolean; _id: string; kind: Page['kind']; slug: string; title: string; published: boolean; pending: boolean; publishedAt: string | null; updatedAt: string; updatedBy: string }

/** Lecture d'une ressource; la clé de cache est l'adresse sans /api/. */
export const useApi = <T>(path: string, enabled = true, refetchInterval?: number) => useQuery({ queryKey: path.split('/'), queryFn: () => api.get<T>(`/api/${path}`), enabled, refetchInterval });

/** Action suivie d'un rafraîchissement des listes concernées. */
export function useAction<A, R>(fn: (arg: A) => Promise<R>, ...refresh: string[]) {
  const client = useQueryClient();
  return useMutation({ mutationFn: fn, onSuccess: () => Promise.all(refresh.map((k) => client.invalidateQueries({ queryKey: [k] }))) });
}

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api.get<{ user: PublicUser | null }>('/api/auth/me').then((r) => r.user), staleTime: 60_000 });
export function useCan(role: Role | readonly Role[]): boolean {
  const { data } = useMe();
  return data ? hasRole(data.roles, role) : false;
}
