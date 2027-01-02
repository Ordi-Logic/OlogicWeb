import type { FastifyInstance } from 'fastify';
import { zPublicUrl } from '@ologic/shared';
import type { Store } from './store';

/** Adresse publique en vigueur : celle de l'administration, sinon PUBLIC_URL de `.env`. */
export async function createPublicUrl(store: Store, fallback: string) {
  // Rangée avec le serveur d'envoi : ni l'une ni l'autre ne suit le contenu dans les exports.
  const col = store.collection<{ _id: string; url: string }>('mail');
  const stored = await col.findOne({ _id: 'public-url' });
  // Un document abîmé ne doit pas empêcher le site de démarrer.
  let saved = zPublicUrl.safeParse(stored).data?.url ?? '';

  return {
    get url() {
      return saved || fallback;
    },
    settings: () => ({ url: saved, fallback }),
    async save(input: unknown) {
      const { url } = zPublicUrl.parse(input);
      if (url) await col.replaceOne({ _id: 'public-url' }, { _id: 'public-url', url }, { upsert: true });
      else await col.deleteOne({ _id: 'public-url' });
      saved = url;
    },
  };
}

export function registerPublicUrl(app: FastifyInstance, address: Awaited<ReturnType<typeof createPublicUrl>>) {
  const admin = { config: { access: 'admin' as const } };
  app.get('/api/mail/public-url', admin, async () => address.settings());
  app.put('/api/mail/public-url', admin, async (req) => {
    await address.save(req.body);
    return address.settings();
  });
}
