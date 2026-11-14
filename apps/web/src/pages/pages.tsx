import { dayPeriod, formatDateLong, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, ErrorState, PageHeader } from '@cupula/ui';
import { useState } from 'react';
import { Link, isRouteErrorResponse, useRouteError } from 'react-router';
import { useDocumentTitle } from '../shell/document-title.ts';
import { RemindersCard } from './reminders-card.tsx';

/** Título da aba: "Página – Cúpula". */
export const usePageTitle = useDocumentTitle;

/** Tela Inicial: a saudação e os lembretes. O resto do conteúdo vem nas próximas fases. */
export function HomePage() {
  const t = useT();
  usePageTitle(null);
  // Fixado na montagem: ler o relógio a cada renderização faria a saudação "pular".
  const [now] = useState(() => Date.now());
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
      <div className="max-w-3xl">
        <RemindersCard />
      </div>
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
