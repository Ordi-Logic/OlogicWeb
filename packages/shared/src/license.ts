// Licence : ce que l'édition Pro ajoute, et l'état montré par l'administration.

export const PRO_FEATURES = ['members', 'mailings', 'activities-pro', 'google-calendar', 'white-label', 'shop'] as const;
export type ProFeature = (typeof PRO_FEATURES)[number];

export type Edition = 'community' | 'pro' | 'grace';

export interface LicenseStatus {
  /** Faux tant qu'aucune clé publique n'est embarquée : rien n'est alors verrouillé. */
  enforced: boolean;
  edition: Edition;
  /** Pourquoi une licence enregistrée ne donne pas le Pro. */
  reason: 'expired' | 'version' | null;
  features: ProFeature[];
  /** Les champs suivants ne sont donnés qu'aux administrateurs. */
  licensedTo?: string;
  expiresAt?: string | null;
  supportUntil?: string | null;
  hasKey?: boolean;
  instanceId?: string;
  telemetry?: boolean;
  /** `TELEMETRY=false` sur le serveur : l'envoi ne peut pas être réactivé ici. */
  telemetryLocked?: boolean;
  lastCheckin?: string | null;
  checkinFailed?: boolean;
}
