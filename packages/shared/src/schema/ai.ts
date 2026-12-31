import { z } from 'zod';
import { zId } from './common';
import { msg, type Msg } from '../i18n';

/* ---------- Assistant IA ---------- */
export const AI_PROVIDERS = ['anthropic', 'openai', 'gemini', 'compatible'] as const;
export type AiProviderKind = (typeof AI_PROVIDERS)[number];
export const AI_PROVIDER_LABELS: Record<AiProviderKind, Msg> = { anthropic: msg('Anthropic (Claude)'), openai: msg('OpenAI'), gemini: msg('Google Gemini'), compatible: msg('Serveur compatible OpenAI') };
/** Seul modèle proposé d'office; les autres fournisseurs donnent leur liste. */
export const AI_DEFAULT_MODEL = 'claude-opus-5-6';

/** Niveaux avec qui une configuration peut être partagée. */
export const AI_SHARE_ROLES = ['lecture', 'web', 'boutique', 'activites', 'admin'] as const;

export const zAiConfigInput = z.object({
  name: z.string().trim().min(1, 'Nom requis').max(100),
  provider: z.enum(AI_PROVIDERS),
  model: z.string().trim().min(1, 'Modèle requis').max(200),
  /** Serveur compatible seulement. */
  baseUrl: z.union([z.literal(''), z.url({ protocol: /^https?$/, error: 'Adresse invalide' }).max(500)]).default(''),
  /** Vide : la clé enregistrée est conservée. */
  apiKey: z.string().trim().max(500).default(''),
  share: z.object({ userIds: z.array(zId).max(200).default([]), roles: z.array(z.enum(AI_SHARE_ROLES)).max(AI_SHARE_ROLES.length).default([]) }).prefault({}),
  /** Jetons par mois et par personne invitée; 0 : sans limite. */
  monthlyLimit: z.number().int().min(0).max(1_000_000_000).default(0),
});
export type AiConfigInput = z.infer<typeof zAiConfigInput>;

export interface AiUsageRow { userId: string; name: string; tokens: number; requests: number }
/** Configuration vue du navigateur : jamais la clé. Les champs après `own` ne sont donnés qu'au propriétaire. */
export interface AiConfigView {
  _id: string; name: string; provider: AiProviderKind; model: string;
  own: boolean; ownerName: string;
  /** Jetons utilisés ce mois-ci par la personne connectée, et sa limite (0 : aucune). */
  used: number; limit: number;
  /** Faux : la clé enregistrée ne peut plus être déchiffrée, il faut la saisir de nouveau. */
  readable?: boolean; hasKey?: boolean; baseUrl?: string; share?: AiConfigInput['share']; monthlyLimit?: number; usage?: AiUsageRow[];
}

export type AiEntry =
  | { type: 'user'; text: string }
  | { type: 'assistant'; text: string }
  | { type: 'tool'; name: string; ok: boolean; summary: string; link?: string }
  | { type: 'error'; text: string };

/** Action qui attend un clic avant d'être exécutée. */
export interface AiPending { callId: string; name: string; summary: string; detail: string; link?: string }
export interface AiChatSummary { _id: string; title: string; updatedAt: string }
export interface AiChatView extends AiChatSummary { configId: string; entries: AiEntry[]; pending: AiPending | null }

export type AiEvent =
  | { type: 'chat'; id: string }
  | { type: 'text'; text: string }
  | { type: 'tool'; entry: AiEntry }
  | { type: 'done'; chat: AiChatView }
  | { type: 'error'; message: string };

export const zAiChatInput = z.object({ configId: zId, message: z.string().trim().min(1).max(20000) });
export const zAiConfirm = z.object({ callId: z.string().max(200), approve: z.boolean() });

export const AI_ACTIONS = ['write', 'rephrase', 'fix', 'shorten', 'excerpt', 'theme'] as const;
export type AiAction = (typeof AI_ACTIONS)[number];
export const zAiComplete = z.object({
  configId: zId,
  action: z.enum(AI_ACTIONS),
  text: z.string().max(100_000).default(''),
  instruction: z.string().max(2000).default(''),
});
