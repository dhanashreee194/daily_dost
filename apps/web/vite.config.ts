import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [
    react(),
    // Web works offline too (app shell cached); desktop/mobile are the primary offline targets.
    VitePWA({
      registerType: 'autoUpdate',
      manifest: { name: 'SimpleCRM', short_name: 'SimpleCRM', theme_color: '#2f6f5e', background_color: '#f7f8f6', display: 'standalone', icons: [] },
    }),
  ],
  server: { port: 5173, strictPort: true },
  clearScreen: false, // keeps Tauri's logs visible
});
