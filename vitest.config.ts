import { defineConfig } from 'vitest/config';

// Les tests d'API passent trois fois : avec MongoDB, avec l'enregistrement en fichiers, puis avec SQLite.
const api = (name: string, store: string) => ({ extends: true as const, test: { name, include: ['tests/api/**/*.test.ts'], env: { STORE: store } } });

export default defineConfig({
  test: {
    hookTimeout: 60000,
    testTimeout: 20000,
    projects: [{ extends: true, test: { name: 'unit', include: ['tests/{unit,store}/**/*.test.{ts,tsx}'] } }, api('api-mongo', 'mongo'), api('api-fichiers', 'files'), api('api-sqlite', 'sqlite')],
  },
});
