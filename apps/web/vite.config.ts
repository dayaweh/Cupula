import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

const API_PORT = process.env.CUPULA_PORT?.trim() || '4317';
const API_TARGET = `http://127.0.0.1:${API_PORT}`;
const API_HOST = `cupula.localhost:${API_PORT}`;
const API_ORIGIN = `http://${API_HOST}`;
const DEV_PORT = 5173;
const DEV_ORIGINS = new Set([`http://cupula.localhost:${DEV_PORT}`]);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    host: '127.0.0.1',
    port: DEV_PORT,
    strictPort: true,
    allowedHosts: ['cupula.localhost'],
    proxy: {
      '/api': {
        target: API_TARGET,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            proxyReq.setHeader('host', API_HOST);
            const origin = proxyReq.getHeader('origin');
            if (typeof origin === 'string' && DEV_ORIGINS.has(origin)) {
              proxyReq.setHeader('origin', API_ORIGIN);
            }
          });
        },
      },
    },
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
  build: {
    // A CSP só aceita fontes e imagens da própria origem (font-src 'self'):
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 500,
  },
});
