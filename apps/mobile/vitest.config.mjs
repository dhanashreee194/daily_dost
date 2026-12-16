import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export default defineConfig({
  esbuild: { jsx: 'automatic' },
  resolve: { alias: [
    { find: /^react$/, replacement: path.join(root, 'node_modules/react') },
    { find: /^react\/jsx-runtime$/, replacement: path.join(root, 'node_modules/react/jsx-runtime.js') },
  ] },
});
