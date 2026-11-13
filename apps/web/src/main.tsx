// Primeiro de tudo: deixa o Zod compatível com a CSP (sem `eval`).
import './zod-csp.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { AppProviders } from './app.tsx';
import { routes } from './router.tsx';
import { SessionGate } from './session/session-gate.tsx';
import './styles.css';

const container = document.getElementById('root');
if (!container) throw new Error('Elemento #root não encontrado no index.html.');

// Sem service worker de propósito nesta fase: os dados são sensíveis e não devem ir para
// o cache do navegador. O manifesto só torna o app instalável.
const router = createBrowserRouter(routes);

createRoot(container).render(
  <StrictMode>
    <AppProviders>
      <SessionGate>
        <RouterProvider router={router} />
      </SessionGate>
    </AppProviders>
  </StrictMode>,
);
