import '../zod-csp.ts';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { RouterProvider, createBrowserRouter } from 'react-router';
import { AppProviders } from '../app.tsx';
import { routes } from '../router.tsx';
import { SessionGate } from '../session/session-gate.tsx';
import { FakeApi } from '../test/fake-api.ts';
import { DemoNotice } from './demo-notice.tsx';
import { seedDemo } from './seed.ts';
import '../styles.css';
import './demo.css';

const container = document.getElementById('root');
if (!container) throw new Error('Elemento #root não encontrado no demo.html.');

const api = new FakeApi();
seedDemo(api, () => Date.now());
api.install();

const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || '/';
const router = createBrowserRouter(routes, { basename });

createRoot(container).render(
  <StrictMode>
    <AppProviders initialStatus={api.status()}>
      <DemoNotice />
      <SessionGate>
        <div className="demo-shell">
          <RouterProvider router={router} />
        </div>
      </SessionGate>
    </AppProviders>
  </StrictMode>,
);
