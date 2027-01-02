import { randomBytes } from 'node:crypto';
import type { Store } from '../store';
import { hashPassword } from './passwords';

/** Remet un compte en service depuis le serveur : nouveau mot de passe et fermeture de ses sessions. */
export async function resetPassword(store: Store, email: string, { disable2fa = false } = {}) {
  const user = await store.users.findOne({ email: email.trim().toLowerCase() });
  if (!user) {
    const known = (await store.users.find().sort({ email: 1 }).toArray()).map((u) => u.email);
    throw new Error(`Aucun compte « ${email} » dans ${store.location}. Comptes : ${known.join(', ') || 'aucun'}.`);
  }
  const password = randomBytes(15).toString('base64url');
  await store.users.updateOne({ _id: user._id }, { $set: { passwordHash: await hashPassword(password), adminReset: null, token: null, invite: null, ...(disable2fa ? { totp: null } : {}) } });
  await store.sessions.deleteMany({ userId: user._id });
  return { email: user.email, password, twoFactor: Boolean(user.totp) && !disable2fa };
}
