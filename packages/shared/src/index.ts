export * from './schema/common';
export * from './schema/layout';
export * from './schema/documents';
export * from './grid';
export * from './css';
export * from './parts';
export * from './transfer';

/** Largeurs des variantes d'images que le serveur sait produire. */
export const IMAGE_WIDTHS = [480, 960, 1600] as const;

/** État des sauvegardes complètes du serveur. */
export interface FullBackupStatus { enabled: boolean; everyHours: number; count: number; lastAt: string | null; error: string | null }

/** Réponse de la vérification de mise à jour; `latest` est nul si aucune Release n'est publiée. */
export interface UpdateStatus {
  current: string;
  latest: { version: string; name: string; notes: string; url: string; publishedAt: string | null; newer: boolean | null } | null;
}

/** Élément de la corbeille, sans sa mise en page. */
export interface TrashItem { _id: string; collection: 'pages' | 'posts'; title: string; slug: string; deletedAt: string; by: string }
export * from './i18n';
export * from './multilingual';
