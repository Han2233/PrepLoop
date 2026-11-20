import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'node',
    // Concurrent PGlite startups share CPU and memory with the individual test deadlines.
    maxWorkers: Math.min(3, availableParallelism()),
    include: ['src/**/*.test.{ts,tsx}', 'eval/**/*.test.ts', 'scripts/**/*.test.ts'],
    exclude: ['node_modules/**', '.next/**', 'e2e/**'],
    // Unit tests must not depend on real model / speech providers or network.
    env: { AI_PROVIDER: 'fake', SPEECH_PROVIDER: 'fake' },
  },
});
