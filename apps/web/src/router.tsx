import { useT } from '@cupula/i18n/react';
import { zonedParts } from '@cupula/i18n';
import { readStored, writeStored } from '@cupula/ui';
import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react';
import type { RouteObject } from 'react-router';
import { Navigate, useLocation, useSearchParams } from 'react-router';
import { ACTIVITY_PATH, SETTINGS_PATH, STYLEGUIDE_PATH } from './areas.ts';
import { usePendingReview } from './api/reviews-hooks.ts';
import { NotFoundPage, RouteErrorPage, HomePage } from './pages/pages.tsx';
import { LoadingRows } from './pages/query-state.tsx';
import { AppShell } from './shell/app-shell.tsx';

const dreamsModule = () => import('./pages/dreams/dreams-routes.tsx');
const DreamsIndexPage = lazy(() => dreamsModule().then((m) => ({ default: m.DreamsIndexPage })));
const DreamsBoardsPage = lazy(() => dreamsModule().then((m) => ({ default: m.DreamBoardsPage })));
const DreamsBoardPage = lazy(() => dreamsModule().then((m) => ({ default: m.DreamBoardPage })));
const DreamsLibraryPage = lazy(() => dreamsModule().then((m) => ({ default: m.DreamLibraryPage })));
const DreamsRealizedPage = lazy(() =>
  dreamsModule().then((m) => ({ default: m.DreamRealizedPage })),
);
const DreamsDetailPage = lazy(() => dreamsModule().then((m) => ({ default: m.DreamDetailPage })));
const ActivityPage = lazy(() =>
  import('./pages/activity.tsx').then((module) => ({ default: module.ActivityPage })),
);
const AiApprovalsPage = lazy(() =>
  import('./pages/ai/approvals-page.tsx').then((module) => ({
    default: module.AiApprovalsPage,
  })),
);
const AiActivityPage = lazy(() =>
  import('./pages/ai/activity-page.tsx').then((module) => ({
    default: module.AiActivityPage,
  })),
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
const CalendarArea = lazy(() =>
  import('./pages/calendar/index.ts').then((module) => ({ default: module.CalendarArea })),
);
const CalendarPage = lazy(() =>
  import('./pages/calendar/index.ts').then((module) => ({ default: module.CalendarPage })),
);
const CalendarRoutinesPage = lazy(() => import('./pages/calendar/routines-page.tsx'));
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
const PeopleListPage = lazy(() =>
  import('./pages/people/people-page.tsx').then((module) => ({
    default: module.PeoplePage,
  })),
);
const PeopleToContactPage = lazy(() =>
  import('./pages/people/to-contact-page.tsx').then((module) => ({
    default: module.ToContactPage,
  })),
);
const PeopleBirthdaysPage = lazy(() =>
  import('./pages/people/birthdays-page.tsx').then((module) => ({
    default: module.BirthdaysPage,
  })),
);
const PersonDetailPage = lazy(() =>
  import('./pages/people/person-page.tsx').then((module) => ({
    default: module.PersonPage,
  })),
);
const TravelPage = lazy(() =>
  import('./pages/travel/travel-page.tsx').then((module) => ({ default: module.TravelPage })),
);
const NewTripPage = lazy(() =>
  import('./pages/travel/travel-form.tsx').then((module) => ({ default: module.NewTripPage })),
);
const TripPage = lazy(() =>
  import('./pages/travel/trip-page.tsx').then((module) => ({ default: module.TripPage })),
);
const WishlistPage = lazy(() =>
  import('./pages/travel/globe/wishlist-page.tsx').then((module) => ({
    default: module.WishlistPage,
  })),
);
const VisitedPage = lazy(() =>
  import('./pages/travel/globe/visited-page.tsx').then((module) => ({
    default: module.VisitedPage,
  })),
);
const ChecklistTemplatesPage = lazy(() =>
  import('./pages/travel/checklist-templates-page.tsx').then((module) => ({
    default: module.ChecklistTemplatesPage,
  })),
);
const goalsModule = () => import('./pages/goals/index.ts');
const GoalsArea = lazy(() => goalsModule().then((m) => ({ default: m.GoalsArea })));
const GoalsTodayPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalsTodayPage })));
const HabitsPage = lazy(() => goalsModule().then((m) => ({ default: m.HabitsPage })));
const HabitDetailPage = lazy(() => goalsModule().then((m) => ({ default: m.HabitDetailPage })));
const GoalsListPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalsListPage })));
const GoalDetailPage = lazy(() => goalsModule().then((m) => ({ default: m.GoalDetailPage })));
const LifeWheelPage = lazy(() => goalsModule().then((m) => ({ default: m.LifeWheelPage })));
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
const journalModule = () => import('./pages/journal/index.ts');
const JournalPage = lazy(() => journalModule().then((m) => ({ default: m.JournalPage })));
const JournalDayPage = lazy(() => journalModule().then((m) => ({ default: m.JournalDayPage })));
const ReviewPage = lazy(() =>
  import('./pages/review/review-page.tsx').then((module) => ({ default: module.ReviewPage })),
);
const YearPage = lazy(() =>
  import('./pages/year/year-page.tsx').then((module) => ({ default: module.YearPage })),
);
const LifeAreaPage = lazy(() =>
  import('./pages/areas/life-area-page.tsx').then((module) => ({
    default: module.LifeAreaPage,
  })),
);
const SearchPage = lazy(() =>
  import('./pages/search/search-page.tsx').then((module) => ({ default: module.SearchPage })),
);

function RouteFallback() {
  const t = useT();
  return <LoadingRows label={t('common.loading')} rows={4} />;
}

function defer(node: ReactNode) {
  return <Suspense fallback={<RouteFallback />}>{node}</Suspense>;
}

const PROJECTS_VIEW_KEY = 'cupula.projects.last-view';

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

function isNarrowViewport(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia('(max-width: 639px)').matches;
}

function storedProjectsView(): 'board' | 'list' {
  return readStored(PROJECTS_VIEW_KEY) === 'list' ? 'list' : 'board';
}

function searchWithout(search: URLSearchParams, name: string): string {
  const copy = new URLSearchParams(search);
  copy.delete(name);
  const text = copy.toString();
  return text.length === 0 ? '' : `?${text}`;
}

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

function CalendarTasksRedirect() {
  const location = useLocation();
  return <Navigate to={{ pathname: '/projetos/tarefas', search: location.search }} replace />;
}

function YearRedirect() {
  const [year] = useState(() => zonedParts(Date.now()).year);
  return <Navigate to={`/meu-ano/${String(year)}`} replace />;
}

function weekStartOfNow(): string {
  const { year, month, day } = zonedParts(Date.now());
  const instant = Date.UTC(year, month - 1, day);
  const weekday = (new Date(instant).getUTCDay() + 6) % 7;
  return new Date(instant - weekday * 86_400_000).toISOString().slice(0, 10);
}

function ReviewRedirect() {
  const t = useT();
  const [fallback] = useState(weekStartOfNow);
  const pending = usePendingReview();
  if (pending.isPending) {
    return <LoadingRows label={t('common.loading')} rows={2} />;
  }
  return <Navigate to={`/revisao/${pending.data?.weekStart ?? fallback}`} replace />;
}

export const routes: RouteObject[] = [
  {
    path: '/',
    element: <AppShell />,
    children: [
      {
        errorElement: <RouteErrorPage />,
        children: [
          { index: true, element: <HomePage /> },
          {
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
          { path: 'anotacoes/:pageId', element: defer(<NotesPageView />) },
          { path: 'diario', element: defer(<JournalPage />) },
          { path: 'diario/:day', element: defer(<JournalDayPage />) },
          { path: 'revisao', element: <ReviewRedirect /> },
          { path: 'revisao/:weekStart', element: defer(<ReviewPage />) },
          { path: 'meu-ano', element: <YearRedirect /> },
          { path: 'meu-ano/:ano', element: defer(<YearPage />) },
          { path: 'areas/:id', element: defer(<LifeAreaPage />) },
          { path: 'busca', element: defer(<SearchPage />) },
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
          { path: 'pessoas', element: defer(<PeopleListPage />) },
          { path: 'pessoas/a-contatar', element: defer(<PeopleToContactPage />) },
          { path: 'pessoas/aniversarios', element: defer(<PeopleBirthdaysPage />) },
          { path: 'pessoas/:personId', element: defer(<PersonDetailPage />) },
          { path: 'viagens', element: defer(<TravelPage />) },
          { path: 'viagens/nova', element: defer(<NewTripPage />) },
          { path: 'viagens/quero-conhecer', element: defer(<WishlistPage />) },
          { path: 'viagens/por-onde-andei', element: defer(<VisitedPage />) },
          { path: 'viagens/modelos', element: defer(<ChecklistTemplatesPage />) },
          { path: 'viagens/:tripId', element: defer(<TripPage />) },
          { path: 'sonhos', element: defer(<DreamsIndexPage />) },
          { path: 'sonhos/quadros', element: defer(<DreamsBoardsPage />) },
          { path: 'sonhos/quadros/:boardId', element: defer(<DreamsBoardPage />) },
          { path: 'sonhos/todos', element: defer(<DreamsLibraryPage />) },
          { path: 'sonhos/realizados', element: defer(<DreamsRealizedPage />) },
          { path: 'sonhos/sonho/:dreamId', element: defer(<DreamsDetailPage />) },
          { path: 'ia/pedidos', element: defer(<AiApprovalsPage />) },
          { path: 'ia/atividade', element: defer(<AiActivityPage />) },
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
