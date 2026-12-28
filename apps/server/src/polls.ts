// Sondages : un vote par personne, le décompte, et leur gestion dans l'administration.
import { createHash } from 'node:crypto';
import type { FastifyInstance } from 'fastify';
import { createT, isChoice, newId, pollOpen, type FieldValues, type Poll, type PollState, type PollTally } from '@ologic/shared';
import { toCsv } from './csv';
import { createLock, HttpError, notFound } from './errors';
import { headerLang } from './i18n';
import type { Store } from './store';

/** Au-delà, le formulaire public ne peut plus remplir le stockage. */
const MAX_VOTES = 20_000;

/** Qui consulte ou vote : un compte, sinon les témoins du navigateur, par identifiant de sondage. */
export interface Voter { userId?: string; cookie: (pollId: string) => string | undefined }

export const voteCookie = (pollId: string) => `ol_poll_${pollId}`;
const memberVote = (pollId: string, userId: string) => createHash('sha256').update(`${pollId}:${userId}`).digest('hex');

/** Une réponse reçue ne doit pas perdre sa question ni son choix. */
export async function assertVotedQuestionsKept(store: Store, prev: Poll, next: Poll) {
  if (!(await store.pollVotes.countDocuments({ pollId: prev._id }, { limit: 1 }))) return;
  const kept = prev.fields.every((old) => {
    const now = next.fields.find((f) => f.id === old.id);
    return now && now.name === old.name && now.type === old.type && old.options.every((o) => now.options.includes(o));
  });
  if (!kept) throw new HttpError(409, 'Ce sondage a déjà des votes : on peut ajouter des questions ou des choix, mais pas en retirer ni les renommer. Remettez-le à zéro d’abord.');
}

export function createPolls(store: Store) {
  // Une seule file : deux envois simultanés d'un compte ne font qu'un vote.
  const lock = createLock();

  async function tally(poll: Poll): Promise<PollTally> {
    const choices = poll.fields.filter(isChoice);
    const result: PollTally = { total: 0, counts: Object.fromEntries(choices.map((f) => [f.name, f.options.map(() => 0)])), answered: Object.fromEntries(choices.map((f) => [f.name, 0])) };
    for await (const { values } of store.pollVotes.find({ pollId: poll._id }, { projection: { values: 1 } })) {
      result.total++;
      for (const f of choices) {
        const chosen = [values[f.name] ?? []].flat().map((v) => f.options.indexOf(String(v))).filter((i) => i >= 0);
        if (chosen.length) result.answered[f.name]++;
        for (const i of chosen) result.counts[f.name][i]++;
      }
    }
    return result;
  }

  async function hasVoted(pollId: string, { userId, cookie }: Voter) {
    // Le témoin désigne le vote : après une remise à zéro, le navigateur peut voter de nouveau.
    const id = userId ? memberVote(pollId, userId) : cookie(pollId);
    return Boolean(id && (await store.pollVotes.findOne({ _id: id, pollId }, { projection: { _id: 1 } })));
  }

  return {
    tally,
    hasVoted,

    /** État des sondages affichés. Les résultats d'un sondage réservé ne sortent pas sans compte. */
    async states(polls: Poll[], voter: Voter, today: string, reserved: (poll: Poll) => Promise<boolean>): Promise<Record<string, PollState>> {
      const entries = await Promise.all(
        polls.map(async (poll) => {
          const voted = await hasVoted(poll._id, voter);
          const due = poll.results === 'closed' ? !pollOpen(poll, today) : poll.results === 'voted' && (voted || !pollOpen(poll, today));
          const shown = due && (Boolean(voter.userId) || !(await reserved(poll)));
          return [poll._id, { voted, results: shown ? await tally(poll) : null }] as const;
        }),
      );
      return Object.fromEntries(entries);
    },

    /** Enregistre un vote et rend son identifiant; null si ce compte ou ce navigateur a déjà voté. */
    vote(poll: Poll, values: FieldValues, voter: Voter): Promise<string | null> {
      return lock(async () => {
        if (await hasVoted(poll._id, voter)) return null;
        if ((await store.pollVotes.countDocuments({ pollId: poll._id })) >= MAX_VOTES) throw new HttpError(429, 'Ce sondage a atteint son nombre maximal de votes');
        const _id = voter.userId ? memberVote(poll._id, voter.userId) : newId();
        await store.pollVotes.insertOne({ _id, pollId: poll._id, values, createdAt: new Date().toISOString() });
        return _id;
      });
    },
  };
}
export type Polls = ReturnType<typeof createPolls>;

export function registerPolls(app: FastifyInstance, store: Store, polls: Polls) {
  const staff = { config: { access: 'ecriture' as const } };
  const load = async (id: string) => {
    const poll = await store.polls.findOne({ _id: id });
    if (!poll) throw notFound('Sondage');
    return poll;
  };
  type ById = { Params: { id: string } };

  app.get('/api/polls/counts', { config: { access: 'lecture' } }, async () => {
    const counts: Record<string, number> = {};
    for await (const v of store.pollVotes.find({}, { projection: { pollId: 1 } })) counts[v.pollId] = (counts[v.pollId] ?? 0) + 1;
    return counts;
  });

  /** Décompte et réponses libres, sans rien qui désigne les votants. */
  app.get<ById>('/api/polls/:id/results', staff, async (req) => {
    const poll = await load(req.params.id);
    const votes = await store.pollVotes.find({ pollId: poll._id }).sort({ createdAt: -1 }).toArray();
    const texts = Object.fromEntries(poll.fields.filter((f) => !isChoice(f)).map((f) => [f.name, votes.map((v) => String(v.values[f.name] ?? '')).filter(Boolean).slice(0, 500)]));
    return { ...(await polls.tally(poll)), texts };
  });

  app.get<ById>('/api/polls/:id/votes.csv', staff, async (req, reply) => {
    const poll = await load(req.params.id);
    const t = createT(headerLang(req));
    const rows: unknown[][] = [[t('Date'), ...poll.fields.map((f) => f.label)]];
    for await (const v of store.pollVotes.find({ pollId: poll._id }).sort({ createdAt: -1 })) rows.push([v.createdAt.slice(0, 10), ...poll.fields.map((f) => v.values[f.name])]);
    return reply.type('text/csv; charset=utf-8').header('content-disposition', 'attachment; filename="sondage.csv"').send(toCsv(rows, t));
  });

  app.delete<ById>('/api/polls/:id/votes', staff, async (req) => {
    const poll = await load(req.params.id);
    const { deletedCount } = await store.pollVotes.deleteMany({ pollId: poll._id });
    return { deleted: deletedCount };
  });
}
