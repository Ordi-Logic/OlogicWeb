import type { AiProviderKind } from '@ologic/shared';

export interface ToolSpec { name: string; description: string; schema: Record<string, unknown> }
export interface ToolCall { id: string; name: string; input: unknown }
export interface ToolResult { id: string; content: string; isError: boolean }
export interface Turn {
  text: string;
  calls: ToolCall[];
  /** Message au format du fournisseur, à ajouter tel quel à l'historique; absent d'une réponse interrompue. */
  message?: unknown;
  tokens: number;
  stop: 'end' | 'tools' | 'length' | 'refusal';
}
export interface TurnRequest { system: string; messages: unknown[]; tools: ToolSpec[]; onText: (text: string) => void; signal?: AbortSignal }

export interface Provider {
  userMessage(text: string): unknown;
  /** Tous les résultats d'un tour, dans le format du fournisseur. */
  toolResults(results: ToolResult[]): unknown[];
  run(request: TurnRequest): Promise<Turn>;
  listModels(): Promise<string[]>;
}
export interface ProviderOptions { kind: AiProviderKind; apiKey: string; model: string; baseUrl: string; fetch: typeof fetch }

/** Refus du fournisseur, avec son message pour la personne qui a configuré la clé. */
export class ProviderError extends Error {
  constructor(public status: number, public reason: string) {
    super(reason);
  }
}
