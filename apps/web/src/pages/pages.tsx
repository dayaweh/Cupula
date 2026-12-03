import type { HomeCard, HomeCardId } from '@cupula/contracts';
import { dayPeriod, formatDateLong, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Card,
  Checkbox,
  EmptyState,
  ErrorState,
  Field,
  Input,
  PageHeader,
  Select,
  cn,
  useToast,
} from '@cupula/ui';
import { Inbox, Pencil, SquareCheck } from 'lucide-react';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Link, useRouteError, useSearchParams } from 'react-router';
import { useCreateTask } from '../api/agenda-hooks.ts';
import { useErrorToast } from '../api/feedback.ts';
import { usePatchSettings, useSettings } from '../api/hooks.ts';
import { useCreatePage } from '../api/notes-hooks.ts';
import { useDocumentTitle } from '../shell/document-title.ts';
import { LoadError, LoadingRows } from './query-state.tsx';
import { RemindersCard } from './reminders-card.tsx';
import { HomeEditor } from './home/home-editor.tsx';
import { ReviewPendingBanner } from './home/review-pending-banner.tsx';
import { TodayFinance } from './home/today-finance.tsx';
import { TodayFocus } from './home/today-focus.tsx';
import { TodayGoals } from './home/today-goals.tsx';
import { TodayJournal } from './home/today-journal.tsx';
import { TodayQuote } from './home/today-quote.tsx';
import { TodayWeather } from './home/today-weather.tsx';
import { dayKeyOf, TodayAgenda, useUserTimeZone } from './home/today-agenda.tsx';
import { TodayDream } from './home/today-dream.tsx';
import { TodayHabits } from './home/today-habits.tsx';
import { TodayPeople } from './home/today-people.tsx';
import { TodayProjects } from './home/today-projects.tsx';
import { TodayTasks } from './home/today-tasks.tsx';
import { TodayTrip } from './home/today-trip.tsx';

export const usePageTitle = useDocumentTitle;

type CaptureDestination = 'note' | 'task';

function isCaptureDestination(value: string): value is CaptureDestination {
  return value === 'note' || value === 'task';
}

function HomeQuickCapture() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const createPage = useCreatePage();
  const createTask = useCreateTask();
  const timeZone = useUserTimeZone();
  const [text, setText] = useState('');
  const [destination, setDestination] = useState<CaptureDestination>('note');
  const [forToday, setForToday] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  const busy = createPage.isPending || createTask.isPending;

  const done = (message: string) => {
    setText('');
    field.current?.focus();
    toast({ tone: 'success', title: message });
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = text.replace(/\s+/gu, ' ').trim().slice(0, 300);
    if (title.length === 0) {
      field.current?.focus();
      return;
    }

    if (destination === 'task') {
      createTask.mutate(
        {
          input: {
            title,
            ...(forToday ? { dueDate: dayKeyOf(Date.now(), timeZone) } : {}),
          },
        },
        {
          onSuccess: () => {
            done(t('home.agenda.capture.savedTask'));
          },
          onError: (error) => {
            notifyError(error, t('home.agenda.capture.failed'));
          },
        },
      );
      return;
    }

    createPage.mutate(
      { title, inbox: true },
      {
        onSuccess: () => {
          done(t('home.agenda.capture.savedNote'));
        },
        onError: (error) => {
          notifyError(error, t('home.agenda.capture.failed'));
        },
      },
    );
  };

  return (
    <Card
      padding="lg"
      role="region"
      aria-label={t('home.cards.capture')}
      className="grid min-w-0 gap-3"
    >
      <form aria-label={t('home.agenda.capture.label')} onSubmit={submit} className="grid gap-3">
        <Field label={t('home.agenda.capture.label')} help={t('home.agenda.capture.hint')}>
          <Input
            ref={field}
            value={text}
            maxLength={300}
            dir="auto"
            placeholder={t('home.agenda.capture.placeholder')}
            onChange={(event) => {
              setText(event.target.value);
            }}
          />
        </Field>
        <div className="flex flex-wrap items-end gap-3">
          <Field
            label={t('home.agenda.capture.destination')}
            className="min-w-40 flex-1 sm:max-w-56"
          >
            <Select
              value={destination}
              onChange={(event) => {
                const next = event.target.value;
                if (isCaptureDestination(next)) setDestination(next);
              }}
            >
              <option value="note">{t('home.agenda.capture.note')}</option>
              <option value="task">{t('home.agenda.capture.task')}</option>
            </Select>
          </Field>
          {destination === 'task' ? (
            <label className="flex min-h-11 items-center gap-2 text-md text-ink">
              <Checkbox
                checked={forToday}
                onCheckedChange={(checked) => {
                  setForToday(checked === true);
                }}
              />
              {t('home.agenda.capture.forToday')}
            </label>
          ) : null}
          <Button
            type="submit"
            loading={busy}
            disabled={text.trim().length === 0}
            iconStart={
              destination === 'task' ? (
                <SquareCheck aria-hidden="true" />
              ) : (
                <Inbox aria-hidden="true" />
              )
            }
            className="max-sm:w-full"
          >
            {t('home.agenda.capture.save')}
          </Button>
        </div>
      </form>
    </Card>
  );
}

function HomeCardBody({ id }: { readonly id: HomeCardId }) {
  switch (id) {
    case 'capture':
      return <HomeQuickCapture />;
    case 'journal':
      return <TodayJournal />;
    case 'agenda':
      return <TodayAgenda />;
    case 'tasks':
      return <TodayTasks />;
    case 'focus':
      return <TodayFocus />;
    case 'habits':
      return <TodayHabits />;
    case 'finance':
      return <TodayFinance />;
    case 'goals':
      return <TodayGoals />;
    case 'projects':
      return <TodayProjects />;
    case 'people':
      return <TodayPeople />;
    case 'trip':
      return <TodayTrip />;
    case 'dream':
      return <TodayDream />;
    case 'weather':
      return <TodayWeather />;
    case 'quote':
      return <TodayQuote />;
    case 'reminders':
      return <RemindersCard />;
    default:
      return null;
  }
}

export function HomePage() {
  const t = useT();
  usePageTitle(null);
  const [now] = useState(() => Date.now());
  const [searchParams, setSearchParams] = useSearchParams();
  const [editing, setEditing] = useState(() => searchParams.get('editar') === 'inicio');
  const settings = useSettings();
  const patch = usePatchSettings();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const greetings = {
    morning: 'home.greeting.morning',
    afternoon: 'home.greeting.afternoon',
    evening: 'home.greeting.evening',
  } as const satisfies Record<string, MessageKey>;

  const cards = settings.data?.home.cards;
  const visible = (cards ?? []).filter((card) => card.visible);

  useEffect(() => {
    if (searchParams.get('editar') !== 'inicio') return;
    setSearchParams(
      (current) => {
        const next = new URLSearchParams(current);
        next.delete('editar');
        return next;
      },
      { replace: true },
    );
  }, [searchParams, setSearchParams]);

  const finish = (next: readonly HomeCard[]) => {
    patch.mutate(
      { home: { cards: next.map((card) => ({ id: card.id, visible: card.visible })) } },
      {
        onSuccess: () => {
          setEditing(false);
          toast({ tone: 'success', title: t('home.editor.saved') });
        },
        onError: (error) => {
          notifyError(error, t('home.editor.saveFailed'));
        },
      },
    );
  };

  return (
    <>
      <PageHeader
        scale="editorial"
        spacing="lg"
        title={t(greetings[dayPeriod(now)])}
        description={t('home.today', { date: formatDateLong(now, { weekday: true }) })}
        actions={
          editing ? undefined : (
            <Button
              type="button"
              variant="secondary"
              iconStart={<Pencil aria-hidden="true" />}
              onClick={() => {
                setEditing(true);
              }}
            >
              {t('home.editor.open')}
            </Button>
          )
        }
      />
      {editing && cards !== undefined ? (
        <HomeEditor
          cards={cards}
          saving={patch.isPending}
          onDone={finish}
          onCancel={() => {
            setEditing(false);
          }}
        />
      ) : settings.isPending ? (
        <LoadingRows label={t('home.cards.loading')} rows={4} />
      ) : settings.isError ? (
        <LoadError
          title={t('home.cards.errorTitle')}
          error={settings.error}
          onRetry={() => {
            void settings.refetch();
          }}
        />
      ) : (
        <div className="grid gap-5">
          <ReviewPendingBanner />
          {visible.length === 0 ? (
            <p className="text-md text-ink-2">{t('home.cards.empty')}</p>
          ) : (
            <div
              role="group"
              aria-label={t('home.cards.grid')}
              className="grid grid-cols-1 gap-[18px] md:grid-cols-3"
            >
              {visible.map((card) => (
                <div
                  key={card.id}
                  className={cn('min-w-0 empty:hidden', card.id === 'capture' && 'md:col-span-3')}
                >
                  <HomeCardBody id={card.id} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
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
      titleAs="h1"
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

export function RouteErrorPage() {
  const t = useT();
  const error = useRouteError();
  usePageTitle(t('error.title'));

  useEffect(() => {
    console.error('[cupula/web] erro de renderização na rota:', error);
  }, [error]);

  return (
    <ErrorState
      size="lg"
      className="pt-[8vh]"
      title={t('error.title')}
      description={t('error.description')}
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
