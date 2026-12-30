import { createRequire } from 'node:module';
import { fileURLToPath, URL } from 'node:url';
import react from '@vitejs/plugin-react';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: [
      { find: '@', replacement: fileURLToPath(new URL('./src', import.meta.url)) },
      // Node loads Fiber through its CommonJS entry. Use the same Three singleton.
      { find: /^three$/, replacement: createRequire(import.meta.url).resolve('three') },
    ],
  },
  test: {
    exclude: [...configDefaults.exclude, '_source/**'],
    server: { deps: { inline: [/three\/examples\/jsm/] } },
    environment: 'jsdom',
    setupFiles: ['./src/test/setup.ts'],
  },
});
