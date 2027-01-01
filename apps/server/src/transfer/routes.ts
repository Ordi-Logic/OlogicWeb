import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { hasRole, TRANSFER_COLLECTIONS, type DataSource, MANAGERS } from '@ologic/shared';
import type { Store } from '../store';
import { createLock, HttpError } from '../errors';
import { maskSource } from '../normalize';
import { createBackup, exportData, planImport, readBackup, runImport } from './transfer';

export function registerTransfer(app: FastifyInstance, store: Store) {
  const lock = createLock();
  const admin = { config: { access: 'admin' as const }, bodyLimit: 300 * 1024 * 1024 };

  app.get('/api/export', { config: { access: MANAGERS } }, async (req, reply) => {
    const q = z.object({ scope: z.enum(['site', ...TRANSFER_COLLECTIONS]), id: z.string().max(64).optional(), media: z.enum(['0', '1']).default('0') }).parse(req.query);
    if ((q.scope === 'site' || q.scope === 'dataSources' || !q.id) && !hasRole(req.user!.roles, 'admin')) throw new HttpError(403, 'Cet export demande le rôle « Administrateur »');
    // Chacun n'exporte que ce que son module gère.
    if (q.scope !== 'site' && !hasRole(req.user!.roles, q.scope === 'products' ? 'boutique' : 'web')) throw new HttpError(403, 'Cet export n’est pas permis à votre rôle');
    const file = await exportData(store, q.scope, q.id, q.media === '1');
    return reply.header('content-disposition', `attachment; filename="ologicweb-${q.scope}-${file.exportedAt.slice(0, 10)}.json"`).send(file);
  });

  app.post('/api/import/preview', admin, async (req) => (await planImport(store, req.body)).preview);

  app.post('/api/import', admin, async (req) => {
    const { file, ...options } = z.object({ file: z.unknown(), mode: z.enum(['merge', 'replace']), onConflict: z.enum(['overwrite', 'skip']).default('overwrite') }).parse(req.body);
    return lock(async () => {
      const plan = await planImport(store, file);
      return { backupId: await runImport(store, plan, options, 'Avant import'), preview: plan.preview };
    });
  });

  app.get('/api/backups', admin, async () => (await store.backups.find().sort({ uploadDate: -1 }).toArray()).map((f) => ({ _id: String(f._id), createdAt: f.uploadDate.toISOString(), size: f.length, reason: String(f.metadata?.reason ?? '') })));
  app.post('/api/backups', admin, async () => ({ _id: await createBackup(store, 'Manuelle') }));
  app.get<{ Params: { id: string } }>('/api/backups/:id', admin, async (req, reply) => {
    const file = await readBackup(store, req.params.id);
    file.data.dataSources = file.data.dataSources?.map((s) => maskSource(s as unknown as DataSource) as unknown as Record<string, unknown>);
    return reply.header('content-disposition', `attachment; filename="ologicweb-sauvegarde-${file.exportedAt.slice(0, 10)}.json"`).send(file);
  });
  app.post<{ Params: { id: string } }>('/api/backups/:id/restore', admin, async (req) =>
    lock(async () => {
      const plan = await planImport(store, await readBackup(store, req.params.id), { trusted: true });
      return { backupId: await runImport(store, plan, { mode: 'replace', onConflict: 'overwrite' }, 'Avant restauration') };
    }),
  );
}
