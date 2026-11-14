import { useT } from '@cupula/i18n/react';
import { lazy, Suspense, type ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { ACTIVITY_PATH, SETTINGS_PATH, STYLEGUIDE_PATH } from './areas.ts';
import { NotFoundPage, RouteErrorPage, HomePage } from './pages/pages.tsx';
import { LoadingRows } from './pages/query-state.tsx';
import { AppShell } from './shell/app-shell.tsx';

/*
 * Telas fora da Inicial entram em blocos próprios: o primeiro carregamento só baixa
 * a casca e a tela pedida. A Inicial fica no bloco principal por ser o destino padrão.
 */
const AreaPlaceholderPage = lazy(() =>
  import('./pages/area-placeholder.tsx').then((module) => ({
    default: module.AreaPlaceholderPage,
  })),
);
const ActivityPage = lazy(() =>
  import('./pages/activity.tsx').then((module) => ({ default: module.ActivityPage })),
);
const SettingsPage = lazy(() =>
  import('./pages/settings/settings-page.tsx').then((module) => ({
    default: module.SettingsPage,
  })),
);
const StyleguidePage = lazy(() =>
  import('./pages/styleguide/styleguide.tsx').then((module) => ({
    default: module.StyleguidePage,
  })),
);
/*
 * Anotações inteiras (casca, árvore, captura e telas) ficam num bloco próprio: o editor é o
 * maior pacote do app e a Tela Inicial não pode pagar por ele (seção 8.4).
 */
const NotesHomePage = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({ default: module.NotesHomePage })),
);
const NotesSectionPlaceholderPage = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({
    default: module.NotesSectionPlaceholderPage,
  })),
);
const NotesOpenPagePlaceholder = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({
    default: module.NotesOpenPagePlaceholder,
  })),
);

/** Enquanto o bloco da tela chega, o conteúdo anuncia que está carregando. */
function RouteFallback() {
  const t = useT();
  return <LoadingRows label={t('common.loading')} rows={4} />;
}

function defer(node: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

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
          { path: 'calendario', element: defer(<AreaPlaceholderPage area="calendar" />) },
          { path: 'anotacoes', element: defer(<NotesHomePage />) },
          {
            path: 'anotacoes/lixeira',
            element: defer(<NotesSectionPlaceholderPage section="trash" />),
          },
          {
            path: 'anotacoes/modelos',
            element: defer(<NotesSectionPlaceholderPage section="templates" />),
          },
          {
            path: 'anotacoes/grafo',
            element: defer(<NotesSectionPlaceholderPage section="graph" />),
          },
          // E3 substitui este placeholder pela tela com o editor da nota.
          { path: 'anotacoes/:pageId', element: defer(<NotesOpenPagePlaceholder />) },
          { path: 'metas', element: defer(<AreaPlaceholderPage area="goals" />) },
          { path: 'financas', element: defer(<AreaPlaceholderPage area="finance" />) },
          { path: 'projetos', element: defer(<AreaPlaceholderPage area="projects" />) },
          { path: 'pessoas', element: defer(<AreaPlaceholderPage area="people" />) },
          { path: 'viagens', element: defer(<AreaPlaceholderPage area="travel" />) },
          { path: 'sonhos', element: defer(<AreaPlaceholderPage area="dreams" />) },
          { path: ACTIVITY_PATH.slice(1), element: defer(<ActivityPage />) },
          { path: SETTINGS_PATH.slice(1), element: defer(<SettingsPage />) },
          { path: `${SETTINGS_PATH.slice(1)}/:section`, element: defer(<SettingsPage />) },
          { path: STYLEGUIDE_PATH.slice(1), element: defer(<StyleguidePage />) },
          { path: '*', element: <NotFoundPage /> },
        ],
      },
    ],
  },
];
