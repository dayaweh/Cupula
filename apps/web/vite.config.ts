import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// Servidor da Cúpula: escuta só em 127.0.0.1, mas só atende pelo nome canônico
// `cupula.localhost` (ver ADR 0003). O mesmo vale para o front em desenvolvimento.
const API_PORT = process.env.CUPULA_PORT?.trim() || '4317';
const API_TARGET = `http://127.0.0.1:${API_PORT}`;
const API_HOST = `cupula.localhost:${API_PORT}`;
const API_ORIGIN = `http://${API_HOST}`;
const DEV_PORT = 5173;
const DEV_ORIGINS = new Set([`http://cupula.localhost:${DEV_PORT}`]);

export default defineConfig({
  plugins: [react(), tailwindcss()],
  server: {
    // Só na máquina local: nada de expor o dev server na rede. Abra pelo nome canônico,
    // http://cupula.localhost:5173, para o cookie de sessão ficar isolado.
    host: '127.0.0.1',
    port: DEV_PORT,
    strictPort: true,
    allowedHosts: ['cupula.localhost'],
    proxy: {
      '/api': {
        target: API_TARGET,
        configure: (proxy) => {
          proxy.on('proxyReq', (proxyReq) => {
            // O servidor só atende o nome canônico: o Host vai reescrito para ele.
            proxyReq.setHeader('host', API_HOST);
            // `Origin` só é trocado quando é o do próprio front de desenvolvimento; qualquer
            // outro segue como veio e o servidor recusa (403).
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
    // nenhum arquivo pode virar data: URI dentro do CSS.
    assetsInlineLimit: 0,
    // As telas fora da Inicial têm blocos próprios; o limite confirma que nenhum
    // bloco voltou a engordar sem necessidade.
    chunkSizeWarningLimit: 500,
  },
});
