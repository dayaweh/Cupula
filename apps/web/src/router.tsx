import type { RouteObject } from 'react-router';
import { ACTIVITY_PATH, SETTINGS_PATH, STYLEGUIDE_PATH } from './areas.ts';
import { ActivityPage } from './pages/activity.tsx';
import { AreaPlaceholderPage, HomePage, NotFoundPage, RouteErrorPage } from './pages/pages.tsx';
import { SettingsPage } from './pages/settings/settings-page.tsx';
import { StyleguidePage } from './pages/styleguide/styleguide.tsx';
import { AppShell } from './shell/app-shell.tsx';

/** Rotas do app. Exportadas para os testes montarem um roteador em memória. */
export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      {
        // Sem caminho: só existe para o erro de uma tela não derrubar a casca.
        errorElement: <RouteErrorPage />,
        children: [
          { index: true, element: <HomePage /> },
          { path: 'calendario', element: <AreaPlaceholderPage area="calendar" /> },
          { path: 'anotacoes', element: <AreaPlaceholderPage area="notes" /> },
          { path: 'metas', element: <AreaPlaceholderPage area="goals" /> },
          { path: 'financas', element: <AreaPlaceholderPage area="finance" /> },
          { path: 'projetos', element: <AreaPlaceholderPage area="projects" /> },
          { path: 'pessoas', element: <AreaPlaceholderPage area="people" /> },
          { path: 'viagens', element: <AreaPlaceholderPage area="travel" /> },
          { path: 'sonhos', element: <AreaPlaceholderPage area="dreams" /> },
          { path: ACTIVITY_PATH.slice(1), element: <ActivityPage /> },
          { path: SETTINGS_PATH.slice(1), element: <SettingsPage /> },
          { path: `${SETTINGS_PATH.slice(1)}/:section`, element: <SettingsPage /> },
          { path: STYLEGUIDE_PATH.slice(1), element: <StyleguidePage /> },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
