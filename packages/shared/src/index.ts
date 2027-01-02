export * from './schema/common';
export * from './schema/layout';
export * from './schema/documents';
export * from './schema/ai';
export * from './grid';
export * from './tabs';
export * from './css';
export * from './parts';
export * from './transfer';
export * from './license';
export * from './shop';

/** Largeurs des variantes d'images que le serveur sait produire. */
export const IMAGE_WIDTHS = [480, 960, 1600] as const;

/** État des sauvegardes complètes du serveur. */
export interface FullBackupStatus {
  enabled: boolean;
  everyHours: number;
  count: number;
  lastAt: string | null;
  error: string | null;
  /** Ce qui empêche de compter sur la copie automatique : elle a échoué, ou ne se fait plus. */
  problem: 'failed' | 'stale' | null;
}

/** Réponse de la vérification de mise à jour; `latest` est nul si aucune Release n'est publiée. */
export interface UpdateStatus {
  current: string;
  latest: { version: string; name: string; notes: string; url: string; publishedAt: string | null; newer: boolean | null } | null;
}

/** Élément de la corbeille, sans sa mise en page. */
export interface TrashItem { _id: string; collection: 'pages' | 'posts'; title: string; slug: string; deletedAt: string; by: string }
/** Redirection d'une ancienne adresse; `to` est nul si la cible n'est plus publiée. */
export interface RedirectItem { from: string; to: string | null; auto: boolean; createdAt: string }
/** Adresse demandée et introuvable. */
export interface MissingItem { path: string; count: number; lastAt: string; referrer: string }

/** Fréquentation d'une période : un élément par jour, puis les pages et les provenances les plus fréquentes. */
export interface StatsReport { enabled: boolean; days: { day: string; views: number; visits: number }[]; pages: { key: string; views: number }[]; sources: { key: string; views: number }[] }

export * from './i18n';
export * from './multilingual';
