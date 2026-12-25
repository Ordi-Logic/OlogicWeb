import { defineConfig } from 'vitest/config';

export default defineConfig({ test: { include: ['tests/{unit,api}/**/*.test.{ts,tsx}'], hookTimeout: 60000, testTimeout: 20000 } });
