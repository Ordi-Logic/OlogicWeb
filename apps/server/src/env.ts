import { resolve } from 'node:path';

// Ce fichier est à la même profondeur dans les sources (src) et dans le serveur compilé (dist).
const appRoot = resolve(import.meta.dirname, '../../..');

export interface Env {
  /** `mongoUri` et `sqlitePath` vides : les données sont enregistrées dans `dataDir`. */
  mongoUri: string;
  sqlitePath: string;
  dbName: string | undefined;
  dataDir: string;
  host: string;
  port: number;
  publicUrl: string;
  trustProxy: boolean;
  allowedPrivateHosts: string[];
  /** Serveur d'envoi des courriels; vide : aucun envoi. */
  smtpUrl: string;
  mailFrom: string;
  /** Dossier des sauvegardes complètes; vide : aucune. */
  backupDir: string;
  /** 0 : pas de sauvegarde automatique. */
  backupEveryHours: number;
  backupKeep: number;
  /** OlogicLicensing, qui reçoit l'annonce de l'instance. */
  licenseServerUrl: string;
  /** Faux : aucune annonce, quoi que dise l'administration. */
  telemetry: boolean;
  /** Faux : le lieu des activités n'est pas envoyé à OpenStreetMap, et leur page n'a pas de carte. */
  geocoding: boolean;
  /** Secret de chiffrement des clés d'IA; vide : fichier `ai.key` du dossier des données. */
  aiSecret: string;
  /** Serveurs d'IA du réseau local permis, en `hôte` ou `hôte:port`. */
  aiAllowedHosts: string[];
}

export function readEnv(e: NodeJS.ProcessEnv = process.env): Env {
  const port = Number(e.PORT ?? 3000);
  if (!Number.isInteger(port) || port < 0 || port > 65535) throw new Error('PORT invalide');
  const backupEveryHours = Number(e.BACKUP_EVERY_HOURS || 24);
  if (!(backupEveryHours >= 0)) throw new Error('BACKUP_EVERY_HOURS invalide');
  const backupKeep = Number(e.BACKUP_KEEP || 7);
  if (!Number.isInteger(backupKeep) || backupKeep < 1) throw new Error('BACKUP_KEEP invalide');
  return {
    backupDir: e.BACKUP_DIR?.trim() ? resolve(appRoot, e.BACKUP_DIR.trim()) : '',
    backupEveryHours,
    backupKeep,
    licenseServerUrl: (e.LICENSE_SERVER_URL?.trim() || 'https://licensing.ordilogic.ca').replace(/\/+$/, ''),
    telemetry: e.TELEMETRY?.trim() !== 'false',
    geocoding: e.GEOCODING?.trim() !== 'false',
    aiSecret: e.AI_SECRET_KEY?.trim() ?? '',
    aiAllowedHosts: (e.AI_ALLOW_PRIVATE_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
    mongoUri: e.MONGODB_URI?.trim() ?? '',
    dbName: e.MONGODB_DB || undefined,
    sqlitePath: e.SQLITE_PATH?.trim() ? resolve(appRoot, e.SQLITE_PATH.trim()) : '',
    dataDir: resolve(appRoot, e.DATA_DIR || 'data'),
    host: e.HOST ?? '0.0.0.0',
    port,
    smtpUrl: e.SMTP_URL?.trim() ?? '',
    mailFrom: e.MAIL_FROM?.trim() ?? '',
    publicUrl: (e.PUBLIC_URL ?? '').replace(/\/+$/, ''),
    trustProxy: e.TRUST_PROXY === 'true',
    allowedPrivateHosts: (e.API_ALLOW_PRIVATE_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean),
  };
}
