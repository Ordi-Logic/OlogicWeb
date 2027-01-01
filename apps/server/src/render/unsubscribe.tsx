// Désabonnement des courriels aux membres et de l'infolettre, par le lien signé reçu dans chaque message.
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import { createT } from '@ologic/shared';
import type { SendView } from '../auth/members';
import { pageLang } from '../i18n';
import type { Mailings } from '../mailings';
import type { Store } from '../store';

export function registerUnsubscribe(app: FastifyInstance, { store, mailings, view }: { store: Store; mailings: Mailings; view: SendView }) {
  const PATH = '/courriels/desabonnement';
  type Link = { Querystring: { adresse?: unknown; jeton?: unknown } };
  const limit = { config: { rateLimit: { max: 10, timeWindow: '1 minute' } }, bodyLimit: 16 * 1024 };

  async function read(req: FastifyRequest<Link>) {
    const { adresse, jeton } = req.query;
    const valid = typeof adresse === 'string' && typeof jeton === 'string' && (await mailings.signed(adresse, jeton));
    return valid ? { email: adresse, token: jeton } : null;
  }
  const invalid = async (req: FastifyRequest, reply: FastifyReply) => {
    reply.code(410);
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Lien expiré'), <p>{t('Ce lien de désabonnement n’est pas valable.')}</p>);
  };

  // La page demande confirmation : les logiciels de courriel visitent les liens d'eux-mêmes.
  app.get<Link>(PATH, async (req, reply) => {
    reply.header('referrer-policy', 'no-referrer');
    const link = await read(req);
    if (!link) return invalid(req, reply);
    const t = createT(await pageLang(store, req));
    const action = `${req.raw.olLang ? `/${req.raw.olLang}` : ''}${PATH}?adresse=${encodeURIComponent(link.email)}&jeton=${link.token}`;
    return view(req, reply, t('Désabonnement'), (
      <form className="ol-member" method="post" action={action}>
        <p>{t('Ne plus envoyer les messages du site à {email}?', { email: link.email })}</p>
        <button type="submit" className="ol-button ol-button-solid">{t('Me désabonner')}</button>
      </form>
    ));
  });
  // Aussi appelée par le bouton « Se désabonner » des logiciels de courriel (RFC 8058).
  app.post<Link>(PATH, limit, async (req, reply) => {
    const link = await read(req);
    if (!link) return invalid(req, reply);
    await mailings.setOptOut(link.email, true);
    await store.subscribers.deleteOne({ _id: link.email });
    const t = createT(await pageLang(store, req));
    return view(req, reply, t('Désabonnement'), <p>{t('Vous ne recevrez plus ces messages.')}</p>);
  });
}
