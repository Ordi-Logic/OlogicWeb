import { hasRole, newId, zAiConfigInput, type AiConfigView, ANY_MODULE } from '@ologic/shared';
import type { AiConfigDoc, Store, UserDoc } from '../store';
import { HttpError, notFound } from '../errors';
import { assertReachable } from '../data/fetchJson';
import type { Vault } from './crypto';

const MAX_CONFIGS = 10;
const thisMonth = () => new Date().toISOString().slice(0, 7);
const usageId = (configId: string, userId: string) => `${configId}:${userId}:${thisMonth()}`;

const invited = (c: AiConfigDoc, user: UserDoc) => hasRole(user.roles, ANY_MODULE) && (c.share.userIds.includes(user._id) || c.share.roles.some((r) => user.roles.includes(r)));

export function createAiConfigs(store: Store, vault: Vault, allowedHosts: string[]) {
  /** La configuration, si la personne en est propriétaire ou invitée; un invité ignore même qu'une autre existe. */
  async function usable(id: string, user: UserDoc): Promise<AiConfigDoc> {
    const c = await store.aiConfigs.findOne({ _id: id });
    if (!c || (c.userId !== user._id && !invited(c, user))) throw notFound('Configuration d’IA');
    return c;
  }
  const own = async (id: string, user: UserDoc) => {
    const c = await store.aiConfigs.findOne({ _id: id, userId: user._id });
    if (!c) throw notFound('Configuration d’IA');
    return c;
  };
  const used = async (configId: string, userId: string) => (await store.aiUsage.findOne({ _id: usageId(configId, userId) }))?.tokens ?? 0;

  async function view(c: AiConfigDoc, user: UserDoc, names: Map<string, string>): Promise<AiConfigView> {
    const mine = c.userId === user._id;
    const base = { _id: c._id, name: c.name, provider: c.provider, model: c.model, own: mine, ownerName: names.get(c.userId) ?? '', used: await used(c._id, user._id), limit: mine ? 0 : c.monthlyLimit };
    if (!mine) return base;
    const usage = (await store.aiUsage.find({ configId: c._id, month: thisMonth() }).sort({ tokens: -1 }).toArray()).map((u) => ({ userId: u.userId, name: names.get(u.userId) ?? '', tokens: u.tokens, requests: u.requests }));
    return { ...base, hasKey: c.apiKey !== '', readable: c.apiKey === '' || (await vault.open(c.apiKey)) !== null, baseUrl: c.baseUrl, share: c.share, monthlyLimit: c.monthlyLimit, usage };
  }

  return {
    usable,
    own,
    async list(user: UserDoc): Promise<AiConfigView[]> {
      const all = (await store.aiConfigs.find().sort({ name: 1 }).toArray()).filter((c) => c.userId === user._id || invited(c, user));
      const names = new Map((await store.users.find({}, { projection: { name: 1 } }).toArray()).map((u) => [u._id, u.name]));
      return Promise.all(all.map((c) => view(c, user, names)));
    },
    /** Les personnes avec qui partager : noms seulement. */
    async people(user: UserDoc) {
      const users = await store.users.find({ roles: { $in: ['lecture', 'web', 'boutique', 'activites', 'admin'] } }, { projection: { name: 1, roles: 1 } }).sort({ name: 1 }).toArray();
      return users.filter((u) => u._id !== user._id).map((u) => ({ _id: u._id, name: u.name, roles: u.roles }));
    },
    async save(user: UserDoc, input: unknown, id?: string) {
      const next = zAiConfigInput.parse(input);
      const prev = id ? await own(id, user) : null;
      if (!prev && (await store.aiConfigs.countDocuments({ userId: user._id })) >= MAX_CONFIGS) throw new HttpError(409, 'Vous avez déjà {max} configurations', undefined, { max: MAX_CONFIGS });
      if (next.provider !== 'compatible') next.baseUrl = '';
      else {
        if (!next.baseUrl) throw new HttpError(400, 'Indiquez l’adresse du serveur');
        next.baseUrl = next.baseUrl.replace(/\/+$/, '');
        assertReachable(new URL(next.baseUrl), allowedHosts);
      }
      // La clé enregistrée n'est pas envoyée à un autre fournisseur ni à un autre serveur.
      const sameTarget = prev && prev.provider === next.provider && prev.baseUrl === next.baseUrl;
      const apiKey = next.apiKey ? await vault.seal(next.apiKey) : sameTarget ? prev.apiKey : '';
      // Un serveur local (Ollama…) n'en demande pas toujours.
      if (!apiKey && next.provider !== 'compatible') throw new HttpError(400, 'Indiquez la clé d’API');
      const doc: AiConfigDoc = { ...next, apiKey, _id: prev?._id ?? newId(), userId: user._id, createdAt: prev?.createdAt ?? new Date().toISOString() };
      await store.aiConfigs.replaceOne({ _id: doc._id }, doc, { upsert: true });
      return doc._id;
    },
    async remove(user: UserDoc, id: string) {
      await own(id, user);
      await store.aiConfigs.deleteOne({ _id: id });
      await store.aiUsage.deleteMany({ configId: id });
    },
    async key(c: AiConfigDoc): Promise<string> {
      if (!c.apiKey) return '';
      const key = await vault.open(c.apiKey);
      if (key === null) throw new HttpError(409, 'La clé enregistrée ne peut plus être lue : saisissez-la de nouveau dans « Mon compte »');
      return key;
    },
    /** La limite ne vise que les personnes invitées. */
    async assertWithinLimit(c: AiConfigDoc, user: UserDoc) {
      if (c.userId !== user._id && c.monthlyLimit && (await used(c._id, user._id)) >= c.monthlyLimit) throw new HttpError(429, 'Vous avez atteint la limite mensuelle de cette configuration partagée');
    },
    async record(c: AiConfigDoc, user: UserDoc, tokens: number) {
      await store.aiUsage.updateOne({ _id: usageId(c._id, user._id) }, { $setOnInsert: { configId: c._id, userId: user._id, month: thisMonth() }, $inc: { tokens, requests: 1 } }, { upsert: true });
    },
  };
}
export type AiConfigs = ReturnType<typeof createAiConfigs>;

/** Compte supprimé : ses configurations et conversations partent avec lui, et il sort des partages. */
export async function forgetAiUser(store: Store, userId: string) {
  for (const c of await store.aiConfigs.find({ userId }).toArray()) await store.aiUsage.deleteMany({ configId: c._id });
  await store.aiConfigs.deleteMany({ userId });
  await store.aiChats.deleteMany({ userId });
  for (const c of await store.aiConfigs.find().toArray())
    if (c.share.userIds.includes(userId)) await store.aiConfigs.updateOne({ _id: c._id }, { $set: { share: { ...c.share, userIds: c.share.userIds.filter((id) => id !== userId) } } });
}
