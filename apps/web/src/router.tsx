import { useT } from '@cupula/i18n/react';
import { readStored, writeStored } from '@cupula/ui';
import { lazy, Suspense, useEffect, type ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { Navigate, useLocation, useSearchParams } from 'react-router';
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
const CalendarRoutinesPage = lazy(() => import('./pages/calendar/routines-page.tsx'));
/*
 * Projetos (fase 6, seção 7.1) num bloco próprio, como Finanças: quadro, lista, arquivo,
 * cúpulas, visão Tarefas e detalhe só chegam quando a área é aberta.
 */
const ProjectsBoardPage = lazy(() =>
  import('./pages/projects/board.tsx').then((module) => ({
    default: module.ProjectsBoardPage,
  })),
);
const ProjectsListPage = lazy(() =>
  import('./pages/projects/list.tsx').then((module) => ({
    default: module.ProjectsListPage,
  })),
);
const ProjectsArchivePage = lazy(() =>
  import('./pages/projects/archive.tsx').then((module) => ({
    default: module.ProjectsArchivePage,
  })),
);
const CupolasPage = lazy(() =>
  import('./pages/projects/cupolas.tsx').then((module) => ({
    default: module.CupolasPage,
  })),
);
const ProjectsTasksPage = lazy(() =>
  import('./pages/projects/tasks.tsx').then((module) => ({
    default: module.ProjectsTasksPage,
  })),
);
const ProjectDetailPage = lazy(() =>
  import('./pages/projects/detail.tsx').then((module) => ({
    default: module.ProjectDetailPage,
  })),
);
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

/* ------------------------------------------------------------------------------------------------
 * Projetos: última visão e destinos antigos (contrato da fase 6, seções 2.10, 7.1, 7.3 e 7.6)
 * ---------------------------------------------------------------------------------------------- */

const PROJECTS_VIEW_KEY = 'cupula.projects.last-view';

/**
 * A visão escolhida é lembrada por pessoa (7.3). A URL manda; a preferência só decide o
 * padrão de quem entra na área sem dizer qual visão quer.
 */
function ProjectsViewMemory({
  view,
  children,
}: {
  readonly view: 'board' | 'list';
  readonly children: ReactNode;
}) {
  useEffect(() => {
    writeStored(PROJECTS_VIEW_KEY, view);
  }, [view]);
  return <>{children}</>;
}

/** Em tela estreita a lista é o modo recomendado e o padrão (7.2 e 7.10). */
function isNarrowViewport(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 639px)').matches;
}

/** Visão lembrada por pessoa; sem escolha gravada, o quadro é o padrão do contrato. */
function storedProjectsView(): 'board' | 'list' {
  return readStored(PROJECTS_VIEW_KEY) === 'list' ? 'list' : 'board';
}

function searchWithout(search: URLSearchParams, name: string): string {
  const copy = new URLSearchParams(search);
  copy.delete(name);
  const text = copy.toString();
  return text.length === 0 ? '' : `?${text}`;
}

/**
 * Entrada de `/projetos`: aceita o endereço canônico do contrato (`?vista=`) e manda cada
 * visão para a sua rota. Sem `vista`, o quadro abre em tela larga e a lista, em 360 px.
 * O bloco do quadro é carregado só quando esta rota é pedida.
 */
const ProjectsIndexPage = lazy(() => {
  function ProjectsIndexGate() {
    const [params] = useSearchParams();
    const vista = params.get('vista');
    if (vista === 'lista' || vista === 'tarefas' || vista === 'arquivo') {
      return <Navigate to={`/projetos/${vista}${searchWithout(params, 'vista')}`} replace />;
    }
    if (vista === null && isNarrowViewport()) {
      return <Navigate to={`/projetos/lista${searchWithout(params, 'vista')}`} replace />;
    }
    /*
     * A entrada sem `cupula` é a da barra lateral: ela abre a última visão escolhida. O
     * link "Quadro" das telas leva `?cupula=`, então continua indo ao quadro mesmo quando
     * a preferência é a lista.
     */
    if (vista === null && !params.has('cupula') && storedProjectsView() === 'list') {
      return <Navigate to={`/projetos/lista${searchWithout(params, 'vista')}`} replace />;
    }
    return (
      <ProjectsViewMemory view="board">
        <ProjectsBoardPage />
      </ProjectsViewMemory>
    );
  }
  return Promise.resolve({ default: ProjectsIndexGate });
});

/** `/calendario/tarefas` deixou de ser tela: o destino novo leva `tarefa` e `dia` (2.10). */
function CalendarTasksRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/projetos/tarefas', search: location.search }} replace />;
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
              { path: 'tarefas', element: <CalendarTasksRedirect /> },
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
          // Fase 6: as rotas fixas vêm antes de `/projetos/:projectId` (7.1).
          { path: 'projetos', element: defer(<ProjectsIndexPage />) },
          {
            path: 'projetos/lista',
            element: defer(
              <ProjectsViewMemory view="list">
                <ProjectsListPage />
              </ProjectsViewMemory>,
            ),
          },
          { path: 'projetos/arquivo', element: defer(<ProjectsArchivePage />) },
          { path: 'projetos/cupulas', element: defer(<CupolasPage />) },
          { path: 'projetos/tarefas', element: defer(<ProjectsTasksPage />) },
          { path: 'projetos/:projectId', element: defer(<ProjectDetailPage />) },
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
