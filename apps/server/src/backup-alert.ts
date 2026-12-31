// Prévient les administrateurs par courriel quand la copie complète automatique ne se fait plus : une fois par panne.
import { createT, type FullBackupStatus } from '@ologic/shared';
import type { Env } from './env';
import { siteLang } from './i18n';
import type { Mailer } from './mail';
import { getSettings } from './render/context';
import type { Store } from './store';

interface Log { warn: (details: unknown, message: string) => void }

export function createBackupAlert(store: Store, env: Env, mailer: Mailer, log: Log) {
  /** Panne déjà signalée : gardée dans le stockage, pour ne pas écrire de nouveau après un redémarrage. */
  const sent = store.collection<{ _id: string; since: string }>('backupAlert');

  return async ({ problem, error, lastAt }: FullBackupStatus): Promise<void> => {
    if (!problem) return void (await sent.deleteOne({ _id: 'copie' }));
    const { send } = mailer;
    // Sans envoi configuré, rien n'est marqué : le message partira dès qu'il le sera.
    if (!send || (await sent.findOne({ _id: 'copie' }))) return;
    const [{ siteName }, lang, users] = await Promise.all([getSettings(store), siteLang(store), store.users.find({ roles: 'admin' }).toArray()]);
    const t = createT(lang);
    const lines = [
      problem === 'failed' ? t('La copie complète automatique du site a échoué : {reason}', { reason: error ?? '' }) : t('La copie complète automatique du site ne se fait plus.'),
      lastAt ? t('Dernière copie réussie : {date}', { date: new Date(lastAt).toLocaleString(lang === 'en' ? 'en-CA' : 'fr-CA', { dateStyle: 'long', timeStyle: 'short' }) }) : t('Aucune copie n’a encore réussi.'),
      // Le lien n'est ajouté que si PUBLIC_URL est connue.
      ...(env.publicUrl ? [`${env.publicUrl}/admin/transfert`] : []),
    ];
    let delivered = false;
    for (const user of users.filter((u) => !u.status || u.status === 'active')) {
      try {
        await send({ to: user.email, subject: `[${siteName}] ${t('Sauvegarde en panne')}`, text: lines.join('\n\n') });
        delivered = true;
      } catch (e) {
        log.warn(e, 'Avis de sauvegarde en panne non envoyé');
      }
    }
    if (delivered) await sent.insertOne({ _id: 'copie', since: new Date().toISOString() });
  };
}
