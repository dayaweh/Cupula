import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Porta padrão do servidor da Cúpula.
const API_TARGET = 'http://127.0.0.1:4317';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Só na máquina local: nada de expor o dev server na rede.
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    proxy: {
      '/api': {
        target: API_TARGET,
        // O servidor recusa (403) Host e Origin que não sejam os dele:
        // os dois são reescritos para o destino.
        changeOrigin: true,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            if (proxyReq.getHeader('origin') !== undefined) {
              proxyReq.setHeader('origin', API_TARGET);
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
    // nenhum arquivo pode virar data: URI dentro do CSS.
    assetsInlineLimit: 0,
  },
});
