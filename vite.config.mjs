import { copyFile, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { defineConfig } from 'vite';
import { routes } from './src/shared/routes.mjs';

export default defineConfig({
  plugins: [{
    name: 'cipher-dashboard-pages',
    // Static servers can resolve deep links without a catch-all rewrite.
    async writeBundle({ dir }) {
      await Promise.all(Object.values(routes).map(async route => {
        const folder = join(dir, route.slice(1));
        await mkdir(folder, { recursive: true });
        await copyFile(join(dir, 'index.html'), join(folder, 'index.html'));
      }));
    },
  }],
});
