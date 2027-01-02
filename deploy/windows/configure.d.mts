export function configure(options: { dataRoot: string; port?: number; storage?: 'files' | 'sqlite' | 'mongo'; mongoUri?: string; telemetry?: boolean; importFrom?: string }): Promise<boolean>;
export function lastToken(log: string): string;
export function waitForSite(options: { dataRoot: string; tries?: number; delay?: number }): Promise<string>;
