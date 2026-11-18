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
const NotesPageView = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({
    default: module.NotesPageView,
  })),
);
const NotesTrashPage = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({ default: module.NotesTrashPage })),
);
const NotesTemplatesPage = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({ default: module.NotesTemplatesPage })),
);
const NotesGraphPage = lazy(() =>
  import('./pages/notes/index.ts').then((module) => ({ default: module.NotesGraphPage })),
);
/*
 * Calendário inteiro (casca, barra, visões e as abas de Tarefas e Rotinas) num bloco
 * próprio: o FullCalendar e as telas do dia não pesam no primeiro carregamento.
 */
const CalendarArea = lazy(() =>
  import('./pages/calendar/index.ts').then((module) => ({ default: module.CalendarArea })),
);
const CalendarPage = lazy(() =>
  import('./pages/calendar/index.ts').then((module) => ({ default: module.CalendarPage })),
);
// As abas têm módulo próprio (E3/E4) e entram no mesmo bloco lazy da área.
const CalendarTasksPage = lazy(() =>
  import('./pages/calendar/tasks-page.tsx').then((module) => ({ default: module.TasksPage })),
);
const CalendarRoutinesPage = lazy(() => import('./pages/calendar/routines-page.tsx'));
/*
 * Metas e Hábitos (fase 4, seção 7.1) num bloco próprio: gráficos e telas da área não pesam
 * no primeiro carregamento.
 */
const goalsModule = () => import('./pages/goals/index.ts');
const GoalsArea = lazy(() => goalsModule().then((m) => ({ default: m.GoalsArea })));
const GoalsTodayPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalsTodayPage })));
const HabitsPage = lazy(() => goalsModule().then((m) => ({ default: m.HabitsPage })));
const HabitDetailPage = lazy(() => goalsModule().then((m) => ({ default: m.HabitDetailPage })));
const GoalsListPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalsListPage })));
const GoalDetailPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalDetailPage })));
const LifeWheelPage = lazy(() => goalsModule().then((m) => ({ default: m.LifeWheelPage })));
/* Finanças (fase 5, seção 7.1) num bloco próprio, como Metas. */
const financeModule = () => import('./pages/finance/index.ts');
const FinanceArea = lazy(() => financeModule().then((m) => ({ default: m.FinanceArea })));
const FinanceOverviewPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceOverviewPage })),
);
const FinanceTransactionsPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceTransactionsPage })),
);
const FinanceAccountsPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceAccountsPage })),
);
const FinanceAccountDetailPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceAccountDetailPage })),
);
const FinanceBudgetPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceBudgetPage })),
);
const FinanceRecurrencesPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceRecurrencesPage })),
);
const FinanceReportsPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceReportsPage })),
);
const FinanceImportPage = lazy(() =>
  financeModule().then((m) => ({ default: m.FinanceImportPage })),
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
          {
            // Um bloco lazy para `/calendario/*` (7.1). Mês e agenda chegam pelos encaixes
            // da casca (import lazy); semana e dia entram quando a D3 publicar as visões.
            path: 'calendario',
            element: defer(<CalendarArea />),
            children: [
              { index: true, element: <CalendarPage /> },
              { path: 'tarefas', element: <CalendarTasksPage /> },
              { path: 'rotinas', element: <CalendarRoutinesPage /> },
            ],
          },
          { path: 'anotacoes', element: defer(<NotesHomePage />) },
          {
            path: 'anotacoes/lixeira',
            element: defer(<NotesTrashPage />),
          },
          {
            path: 'anotacoes/modelos',
            element: defer(<NotesTemplatesPage />),
          },
          {
            path: 'anotacoes/grafo',
            element: defer(<NotesGraphPage />),
          },
          // E3: nota aberta com editor e autosave.
          { path: 'anotacoes/:pageId', element: defer(<NotesPageView />) },
          {
            path: 'metas',
            element: defer(<GoalsArea />),
            children: [
              { index: true, element: defer(<GoalsTodayPage />) },
              { path: 'habitos', element: defer(<HabitsPage />) },
              { path: 'habitos/:habitId', element: defer(<HabitDetailPage />) },
              { path: 'metas', element: defer(<GoalsListPage />) },
              { path: 'metas/:goalId', element: defer(<GoalDetailPage />) },
              { path: 'roda-da-vida', element: defer(<LifeWheelPage />) },
            ],
          },
          {
            path: 'financas',
            element: defer(<FinanceArea />),
            children: [
              { index: true, element: defer(<FinanceOverviewPage />) },
              { path: 'lancamentos', element: defer(<FinanceTransactionsPage />) },
              { path: 'contas', element: defer(<FinanceAccountsPage />) },
              { path: 'contas/:accountId', element: defer(<FinanceAccountDetailPage />) },
              { path: 'orcamento', element: defer(<FinanceBudgetPage />) },
              { path: 'recorrencias', element: defer(<FinanceRecurrencesPage />) },
              { path: 'relatorios', element: defer(<FinanceReportsPage />) },
              { path: 'importar', element: defer(<FinanceImportPage />) },
            ],
          },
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
