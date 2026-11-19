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
  useToast,
} from '@cupula/ui';
import { Inbox, SquareCheck } from 'lucide-react';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { Link, useRouteError } from 'react-router';
import { useCreateTask } from '../api/agenda-hooks.ts';
import { useErrorToast } from '../api/feedback.ts';
import { useCreatePage } from '../api/notes-hooks.ts';
import { useDocumentTitle } from '../shell/document-title.ts';
import { RemindersCard } from './reminders-card.tsx';
import { dayKeyOf, TodayAgenda, useUserTimeZone } from './home/today-agenda.tsx';
import { TodayHabits } from './home/today-habits.tsx';
import { TodayProjects } from './home/today-projects.tsx';
import { TodayTasks } from './home/today-tasks.tsx';

/** Título da aba: "Página – Cúpula". */
export const usePageTitle = useDocumentTitle;

/** Os dois destinos da captura rápida da Início (2.14). */
type CaptureDestination = 'note' | 'task';

function isCaptureDestination(value: string): value is CaptureDestination {
  return value === 'note' || value === 'task';
}

/**
 * Captura rápida da Início (contrato da fase 2, seção 2.14).
 *
 * Um campo e um seletor de destino: "Nota" guarda na Caixa de Entrada das Anotações (o
 * padrão da fase 1) e "Tarefa" cria a tarefa pela rota própria (`POST /tasks`). O prazo de
 * hoje é escolha explícita — nada de linguagem natural ("amanhã 15h") nesta fase. Enter
 * guarda e mantém o foco, como na captura das Anotações.
 */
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
    // O título é uma linha só (contrato): espaço em branco vira espaço, e o teto é 300.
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
    <Card padding="lg">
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

/**
 * Tela Inicial (contrato da fase 2, seções 7.8 e 9.5/E5).
 *
 * Abaixo da saudação: a captura rápida com destino, a **agenda de hoje** pelo feed único
 * (eventos, tarefas com hora, rotinas e lembretes, inclusive os de nota) e o cartão de
 * **tarefas e rotinas do dia**, com marcação de passo ali mesmo. O cartão de lembretes da
 * fase 0 continua no fim. Hábitos, finanças e metas ficam para a fase 10.
 */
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
      <div className="grid max-w-3xl gap-5">
        <HomeQuickCapture />
        <TodayAgenda />
        <TodayTasks />
        <TodayHabits />
        <TodayProjects />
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

/**
 * Limite de erro das rotas: a casca continua de pé e a tela quebrada vira um ErrorState.
 *
 * A mensagem crua do erro é detalhe interno (QA-1-13): fica só no console, e a tela diz o que
 * aconteceu e o que a pessoa pode fazer.
 */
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
