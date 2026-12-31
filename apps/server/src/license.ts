// Licence : vérification hors ligne de la clé signée, annonce à OlogicLicensing et réception d'une clé attribuée en ligne.
import { createPublicKey, randomUUID, verify } from 'node:crypto';
import { existsSync } from 'node:fs';
import { arch, cpus, platform, totalmem } from 'node:os';
import type { FastifyBaseLogger, FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hasRole, msg, PRO_FEATURES, type LicenseStatus, type ProFeature, ANY_MODULE } from '@ologic/shared';
import pkg from '../../../package.json';
import type { Env } from './env';
import { HttpError } from './errors';
import type { Store } from './store';

declare module 'fastify' {
  /** Fonction Pro exigée par la route. */
  interface FastifyContextConfig { feature?: ProFeature }
}

/**
 * Clé publique du logiciel « ologicweb » d'OlogicLicensing (Logiciels et clés), au format PEM. Vide : aucune licence ne
 * peut être vérifiée, et aucune fonction n'est verrouillée (les tests s'en servent). Elle n'est pas configurable : une autre clé suffirait à forger des licences.
 */
const PUBLIC_KEY = `-----BEGIN PUBLIC KEY-----
MCowBQYDK2VwAyEA2HsODyux5MYxPIvE219LYif4os1t2YBwVn65/08xozU=
-----END PUBLIC KEY-----`;

const PRODUCT = 'ologicweb';
const PREFIX = 'OLOGICWEB-V1';
const GRACE_DAYS = 14;
const DAY = 86_400_000;
const MAX_KEY = 4096;
const B64URL = /^[A-Za-z0-9_-]+$/;
const TIMEOUT = 8000;
const HOUR = 3_600_000;

const zDate = z.string().max(40).refine((v) => Number.isFinite(Date.parse(v)));
// Format produit par OlogicLicensing (apps/server/src/licensing/format.ts).
const zPayload = z.object({
  licensedTo: z.string().min(1).max(200),
  issuedAt: zDate,
  features: z.array(z.string().max(100)).max(50),
  expiresAt: zDate.nullable().default(null),
  supportUntil: zDate.nullable().default(null),
});
export type Payload = z.infer<typeof zPayload>;

/** Contenu d'une clé dont la signature est valide, sinon `null`. */
export function readKey(key: string, publicKey: string): Payload | null {
  const text = key.trim();
  const parts = text.split('.');
  if (!publicKey || text.length > MAX_KEY || parts.length !== 3 || parts[0] !== PREFIX || !B64URL.test(parts[1]!) || !B64URL.test(parts[2]!)) return null;
  try {
    if (!verify(null, Buffer.from(`${PREFIX}.${parts[1]}`), createPublicKey(publicKey), Buffer.from(parts[2]!, 'base64url'))) return null;
    return zPayload.parse(JSON.parse(Buffer.from(parts[1]!, 'base64url').toString('utf8')));
  } catch {
    return null;
  }
}

/** Une licence sans échéance reste valable pour toute version publiée pendant la période de mises à jour. */
export function evaluate(payload: Payload | null, releaseDate: string, now = Date.now()): Pick<LicenseStatus, 'edition' | 'reason' | 'features'> {
  const none = (reason: LicenseStatus['reason']) => ({ edition: 'community' as const, reason, features: [] });
  if (!payload) return none(null);
  const expiry = payload.expiresAt ? Date.parse(payload.expiresAt) : Infinity;
  if (now >= expiry + GRACE_DAYS * DAY) return none('expired');
  if (payload.supportUntil && Date.parse(releaseDate) > Date.parse(payload.supportUntil)) return none('version');
  return { edition: now < expiry ? 'pro' : 'grace', reason: null, features: PRO_FEATURES.filter((f) => payload.features.includes(f)) };
}

interface Doc { _id: 'license'; instanceId: string; key?: string; telemetry?: boolean; lastCheckin?: string; checkinFailed?: boolean }

export interface LicenseOptions { publicKey?: string; releaseDate?: string; fetch?: typeof fetch }

export async function createLicense(store: Store, env: Pick<Env, 'licenseServerUrl' | 'telemetry'>, log: FastifyBaseLogger, options: LicenseOptions = {}) {
  const { publicKey = PUBLIC_KEY, releaseDate = pkg.releaseDate } = options;
  const request = options.fetch ?? fetch;
  const col = store.collection<Doc>('license');
  // L'identifiant d'instance est tiré au hasard et ne dit rien de la machine ni du site.
  await col.updateOne({ _id: 'license' }, { $setOnInsert: { instanceId: randomUUID() } }, { upsert: true });
  let doc = (await col.findOne({ _id: 'license' }))!;
  let payload = doc.key ? readKey(doc.key, publicKey) : null;

  async function save(patch: Partial<Doc>) {
    await col.updateOne({ _id: 'license' }, { $set: patch });
    doc = { ...doc, ...patch };
    if ('key' in patch) payload = doc.key ? readKey(doc.key, publicKey) : null;
  }

  const state = () => evaluate(payload, releaseDate);
  const has = (feature: ProFeature) => !publicKey || state().features.includes(feature);
  const telemetry = () => env.telemetry && doc.telemetry !== false;

  async function setKey(key: string) {
    if (!publicKey) throw new HttpError(409, 'Cette version d’OlogicWeb ne vérifie pas encore les licences');
    if (!readKey(key, publicKey)) throw new HttpError(400, 'Clé de licence refusée : format ou signature invalide');
    await save({ key: key.trim() });
  }

  /** Annonce l'instance et reçoit la clé qui lui est attribuée. Un échec ne change rien à la licence en place. */
  async function checkin(): Promise<void> {
    try {
      const res = await request(`${env.licenseServerUrl}/api/v1/instances/checkin`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'user-agent': 'OlogicWeb' },
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT),
        // Ni nom, ni courriel, ni adresse du site, ni contenu.
        body: JSON.stringify({
          schema: 1,
          product: PRODUCT,
          instanceId: doc.instanceId,
          version: pkg.version,
          installType: existsSync('/.dockerenv') ? 'docker' : 'native',
          hardware: { cpuModel: cpus()[0]?.model.slice(0, 200) ?? null, cpuCount: cpus().length, memoryBytes: totalmem(), platform: platform(), arch: arch() },
          license: { key: doc.key, state: state().edition },
        }),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      if (res.status === 200) {
        const { license } = (await res.json()) as { license?: unknown };
        // Une clé attribuée ne remplace jamais une clé plus récente, collée à la main par exemple.
        const next = typeof license === 'string' ? readKey(license, publicKey) : null;
        if (next && (!payload || Date.parse(next.issuedAt) >= Date.parse(payload.issuedAt))) await save({ key: (license as string).trim() });
      }
      await save({ lastCheckin: new Date().toISOString(), checkinFailed: false });
    } catch (e) {
      log.debug(e, 'Annonce à OlogicLicensing impossible');
      await save({ checkinFailed: true });
    }
  }

  let timer: NodeJS.Timeout | undefined;
  let running: Promise<void> | null = null;
  let sentAt = 0;
  /** Rien ne part avant la création du premier compte : l'écran d'installation annonce l'envoi et permet de le couper. */
  async function tick() {
    if (!telemetry() || Date.now() - sentAt < DAY || !(await store.users.countDocuments({}, { limit: 1 }))) return;
    sentAt = Date.now();
    await checkin();
  }
  const run = () => (running ??= tick().catch((e: unknown) => log.warn(e, 'Licence')).finally(() => (running = null)));

  return {
    has,
    checkin,
    setKey,
    removeKey: () => save({ key: '' }),
    setTelemetry: (enabled: boolean) => save({ telemetry: enabled }),
    status(admin: boolean): LicenseStatus {
      const base = { enforced: Boolean(publicKey), ...state() };
      if (!admin) return base;
      return {
        ...base,
        licensedTo: payload?.licensedTo,
        expiresAt: payload?.expiresAt,
        supportUntil: payload?.supportUntil,
        hasKey: Boolean(doc.key),
        instanceId: doc.instanceId,
        telemetry: telemetry(),
        telemetryLocked: !env.telemetry,
        lastCheckin: doc.lastCheckin ?? null,
        checkinFailed: doc.checkinFailed ?? false,
      };
    },
    /** Envoi automatique : lancé par le serveur seulement, jamais par les tests. */
    start() {
      void run();
      timer = setInterval(() => void run(), HOUR).unref();
    },
    async stop() {
      clearInterval(timer);
      await running;
    },
  };
}
export type License = Awaited<ReturnType<typeof createLicense>>;

export const PRO_REQUIRED = msg('Cette fonction demande OlogicWeb Pro (« Licence »).');
export const proRequired = () => new HttpError(403, PRO_REQUIRED);

export function registerLicense(app: FastifyInstance, license: License) {
  // Après le contrôle d'accès, pour ne rien apprendre à qui n'est pas connecté.
  app.addHook('preHandler', async (req) => {
    const { feature } = req.routeOptions.config;
    if (feature && !license.has(feature)) throw proRequired();
  });

  const admin = { config: { access: 'admin' as const, rateLimit: { max: 20, timeWindow: '1 minute' } } };
  const status = () => license.status(true);
  app.get('/api/license', { config: { access: ANY_MODULE } }, async (req) => license.status(hasRole(req.user!.roles, 'admin')));
  app.put('/api/license', admin, async (req) => {
    await license.setKey(z.object({ key: z.string().trim().min(1, 'Clé requise').max(MAX_KEY) }).parse(req.body).key);
    return status();
  });
  app.delete('/api/license', admin, async () => {
    await license.removeKey();
    return status();
  });
  app.post('/api/license/checkin', admin, async () => {
    if (status().telemetryLocked) throw new HttpError(409, 'L’envoi est désactivé sur le serveur (TELEMETRY=false)');
    await license.checkin();
    return status();
  });
  app.put('/api/license/telemetry', admin, async (req) => {
    await license.setTelemetry(z.object({ enabled: z.boolean() }).parse(req.body).enabled);
    return status();
  });
}
