import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  test: {
    environment: 'jsdom',
    include: ['tests/unit/**/*.test.ts', 'tests/integration/**/*.test.ts'],
    setupFiles: ['tests/setup.ts'],
    restoreMocks: true,
    // Eight concurrent jsdom workers can exceed the startup timeout on Windows
    // CI runners and local antivirus-scanned checkouts. Sequential files stay
    // under 15s and keep every test isolated.
    fileParallelism: false,
  },
});
