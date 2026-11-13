import { dayPeriod, formatDateLong, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  EmptyState,
  ErrorState,
  InboxIllustration,
  PageHeader,
  type AreaId,
} from '@cupula/ui';
import { Settings } from 'lucide-react';
import { useEffect } from 'react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { AREAS } from '../areas.ts';

/** Título da aba: "Página – Cúpula". */
export function usePageTitle(title: string | null): void {
  const t = useT();
  const appName = t('app.name');
  useEffect(() => {
    document.title = title ? `${title} – ${appName}` : appName;
  }, [title, appName]);
}

/** Tela Inicial: por ora só a saudação e um estado vazio. O conteúdo vem nas próximas fases. */
export function HomePage() {
  const t = useT();
  usePageTitle(null);
  const now = Date.now();
  const greetings = {
    morning: 'home.greeting.morning',
    afternoon: 'home.greeting.afternoon',
    evening: 'home.greeting.evening',
  } as const satisfies Record<string, MessageKey>;

  return (
    <>
      <PageHeader
        scale="editorial"
        spacing="lg"
        title={t(greetings[dayPeriod(now)])}
        description={t('home.today', { date: formatDateLong(now, { weekday: true }) })}
      />
      <EmptyState
        size="lg"
        className="pt-4"
        illustration={<InboxIllustration className="illustration" />}
        title={t('home.empty.title')}
        description={t('home.empty.description')}
      />
    </>
  );
}

type FutureAreaId = Exclude<AreaId, 'home'>;

const areaCopy = {
  calendar: { description: 'areas.calendar.description', future: 'areas.calendar.future' },
  notes: { description: 'areas.notes.description', future: 'areas.notes.future' },
  goals: { description: 'areas.goals.description', future: 'areas.goals.future' },
  finance: { description: 'areas.finance.description', future: 'areas.finance.future' },
  projects: { description: 'areas.projects.description', future: 'areas.projects.future' },
  people: { description: 'areas.people.description', future: 'areas.people.future' },
  travel: { description: 'areas.travel.description', future: 'areas.travel.future' },
  dreams: { description: 'areas.dreams.description', future: 'areas.dreams.future' },
} as const satisfies Record<FutureAreaId, { description: MessageKey; future: MessageKey }>;

/** Página de uma área que ainda não foi construída: diz isso, sem inventar funcionalidade. */
export function AreaPlaceholderPage({ area }: { area: FutureAreaId }) {
  const t = useT();
  const definition = AREAS.find((item) => item.id === area);
  const title = definition ? t(definition.labelKey) : '';
  const Icon = definition?.icon;
  usePageTitle(title);

  return (
    <>
      <PageHeader
        title={title}
        description={t(areaCopy[area].description)}
        icon={Icon ? <Icon aria-hidden="true" /> : undefined}
      />
      <EmptyState size="lg" title={t('areas.comingSoon')} description={t(areaCopy[area].future)} />
    </>
  );
}

export function SettingsPage() {
  const t = useT();
  usePageTitle(t('nav.settings'));
  return (
    <>
      <PageHeader
        title={t('nav.settings')}
        description={t('settings.description')}
        icon={<Settings aria-hidden="true" />}
      />
      <EmptyState size="lg" title={t('areas.comingSoon')} description={t('settings.future')} />
    </>
  );
}

export function NotFoundPage() {
  const t = useT();
  usePageTitle(t('notFound.title'));
  return (
    <EmptyState
      size="lg"
      className="pt-[12vh]"
      title={t('notFound.title')}
      description={t('notFound.description')}
      action={
        <Button asChild variant="secondary">
          <Link to="/">{t('common.backHome')}</Link>
        </Button>
      }
    />
  );
}

function describeError(error: unknown): string | undefined {
  if (isRouteErrorResponse(error)) return `${error.status} ${error.statusText}`;
  if (error instanceof Error) return error.message;
  return undefined;
}

/** Limite de erro das rotas: a casca continua de pé e a tela quebrada vira um ErrorState. */
export function RouteErrorPage() {
  const t = useT();
  const error = useRouteError();
  usePageTitle(t('error.title'));
  return (
    <ErrorState
      size="lg"
      className="pt-[8vh]"
      title={t('error.title')}
      description={t('error.description')}
      details={describeError(error)}
      action={
        <>
          <Button
            onClick={() => {
              window.location.reload();
            }}
          >
            {t('error.reload')}
          </Button>
          <Button asChild variant="secondary">
            <Link to="/">{t('common.backHome')}</Link>
          </Button>
        </>
      }
    />
  );
}
