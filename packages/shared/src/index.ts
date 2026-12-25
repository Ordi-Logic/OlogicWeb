export * from './schema/common';
export * from './schema/layout';
export * from './schema/documents';
export * from './grid';
export * from './css';
export * from './transfer';

/** Réponse de la vérification de mise à jour; `latest` est nul si aucune Release n'est publiée. */
export interface UpdateStatus {
  current: string;
  latest: { version: string; name: string; notes: string; url: string; publishedAt: string | null; newer: boolean | null } | null;
}
