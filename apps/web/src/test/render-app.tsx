import { render } from '@testing-library/react';
import { RouterProvider, createMemoryRouter } from 'react-router';
import { AppProviders } from '../app.tsx';
import { routes } from '../router.tsx';
import { SessionGate } from '../session/session-gate.tsx';
import { FakeApi } from './fake-api.ts';

export interface RenderAppOptions {
  api?: FakeApi;
  gate?: boolean;
}

export function renderApp(path = '/', options: RenderAppOptions = {}) {
  const api = (options.api ?? new FakeApi()).install();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const view = render(
    <AppProviders initialStatus={options.gate === true ? undefined : api.status()}>
      <SessionGate>
        <RouterProvider router={router} />
      </SessionGate>
    </AppProviders>,
  );
  return { api, router, ...view };
}
