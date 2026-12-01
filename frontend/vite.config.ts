import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

const hotReload = process.env.HOT_RELOAD !== 'false';

function getAppVersion(): string {
  // Vite embeds this UTC build timestamp in the bundle, keeping it stable on reload.
  const buildDate = new Date();
  const year = String(buildDate.getUTCFullYear() % 100).padStart(2, '0');
  const month = String(buildDate.getUTCMonth() + 1).padStart(2, '0');
  const day = String(buildDate.getUTCDate()).padStart(2, '0');
  const hour = String(buildDate.getUTCHours()).padStart(2, '0');
  const minute = String(buildDate.getUTCMinutes()).padStart(2, '0');
  const second = String(buildDate.getUTCSeconds()).padStart(2, '0');
  return `${day}.${month}.${year} ${hour}:${minute}:${second}`;
}

export default defineConfig({
  plugins: [react()],
  define: {
    __APP_VERSION__: JSON.stringify(getAppVersion()),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  server: {
    port: 3000,
    hmr: hotReload,
    watch: hotReload
      ? { usePolling: true, interval: Number(process.env.HOT_RELOAD_INTERVAL) || 1000 }
      : { usePolling: false, ignored: ['**/*'] },
    proxy: {
      '/api': {
        target: process.env.API_PROXY_TARGET || 'http://localhost:8000',
        changeOrigin: true,
      },
    },
  },
});
