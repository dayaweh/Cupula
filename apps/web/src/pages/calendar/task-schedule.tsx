import type { CalendarSummary, TaskSummary, TaskTimeBlockInput } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
} from '@cupula/ui';
import { Draggable } from '@fullcalendar/interaction';
import { CalendarClock } from 'lucide-react';
import { useEffect, useId, useRef, useState, type SyntheticEvent } from 'react';
import { timeInZone } from './agenda-item.tsx';
import { localDay, type ExternalDrop } from './fullcalendar-adapter.tsx';
import { parseZonedDateTimeInput } from './timezone-select.tsx';

/**
 * Painel "Tarefas para agendar" e diálogo do bloco de tempo (contrato da fase 6, 2.7 e 7.7).
 *
 * O arrastar em si é do `Draggable` do `@fullcalendar/interaction` já instalado na fase 2: o
 * painel só marca cada tarefa aberta com `data-task-drag`, e o adaptador da grade recebe o
 * `drop` e abre este diálogo. Nenhuma chamada de API mora aqui — a casca liga o formulário a
 * `POST /tasks/:id/time-blocks` e cuida dos avisos.
 *
 * Regras da 2.7 que o módulo garante sem depender da tela:
 * - a duração fica **sempre** entre 5 e 480 minutos (`LIMITS.projectBlockMinutes*`);
 * - sem duração no gesto, vale a estimativa da tarefa ou 30 min;
 * - soltar no mês (dia inteiro) cai às 09:00, como a 7.7 pede;
 * - o bloco só entra em calendário **local**: o espelho do Google nem aparece no seletor.
 */

const MINUTE_MS = 60_000;

/** Janela de duração do bloco, a mesma do contrato (5–480 min). */
export const BLOCK_MIN_MINUTES = LIMITS.projectBlockMinutesMin;
export const BLOCK_MAX_MINUTES = LIMITS.projectBlockMinutesMax;

/** Duração padrão quando a tarefa não tem estimativa (2.7). */
export const BLOCK_DEFAULT_MINUTES = 30;

/** Hora local em que soltar no mês cai (7.7). */
export const BLOCK_DEFAULT_HOUR = 9;

export interface TaskBlockWindow {
  readonly startAt: number;
  readonly endAt: number;
}

/** Duração dentro da janela de 5 a 480; ausente ou inválida cai nos 30 min padrão. */
export function clampBlockMinutes(minutes: number | null | undefined): number {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return BLOCK_DEFAULT_MINUTES;
  }
  return Math.min(BLOCK_MAX_MINUTES, Math.max(BLOCK_MIN_MINUTES, Math.round(minutes)));
}

/** A duração da tarefa, já presa à janela de 5 a 480 (2.7). */
export function defaultBlockMinutes(task: Pick<TaskSummary, 'estimateMinutes'>): number {
  return clampBlockMinutes(task.estimateMinutes);
}

/** Intervalo a partir de um início e de uma duração em minutos. */
export function blockWindowAt(startAt: number, minutes: number): TaskBlockWindow {
  return { startAt, endAt: startAt + clampBlockMinutes(minutes) * MINUTE_MS };
}

function dayAtHour(day: string, hour: number, timeZone: string): number | null {
  return parseZonedDateTimeInput(`${day}T${String(hour).padStart(2, '0')}:00`, timeZone);
}

/** Bloco pedido pelo menu "Agendar bloco…": o dia escolhido às 09:00 locais (7.7). */
export function blockWindowFromMenu(
  task: Pick<TaskSummary, 'estimateMinutes'>,
  day: string,
  timeZone: string,
): TaskBlockWindow {
  const startAt = dayAtHour(day, BLOCK_DEFAULT_HOUR, timeZone) ?? Date.now();
  return blockWindowAt(startAt, defaultBlockMinutes(task));
}

/**
 * Bloco criado ao soltar a tarefa na grade (2.7). Na grade de horários o horário é o do
 * gesto; no mês (`allDay`), a 7.7 fixa 09:00. A duração é sempre a da tarefa, presa a 5–480.
 */
export function blockWindowFromDrop(
  drop: ExternalDrop,
  task: Pick<TaskSummary, 'estimateMinutes'>,
  timeZone: string,
): TaskBlockWindow {
  if (drop.allDay) {
    const day = localDay(drop.date, timeZone);
    return blockWindowFromMenu(task, day, timeZone);
  }
  return blockWindowAt(drop.date, defaultBlockMinutes(task));
}

/** Calendários que aceitam bloco: só os locais (2.7 e 6.4). */
export function localCalendars(calendars: readonly CalendarSummary[]): readonly CalendarSummary[] {
  return calendars.filter((calendar) => calendar.origin === 'local');
}

/* ------------------------------------------------------------------------------------------------
 * Painel
 * ---------------------------------------------------------------------------------------------- */

export interface TaskSchedulePanelProps {
  /** Tarefas visíveis na pessoa; o painel filtra as abertas de primeiro nível (2.4). */
  readonly tasks: readonly TaskSummary[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  /** Abre o diálogo com dia, hora e duração para teclado e celular (7.7). */
  readonly onSchedule: (task: TaskSummary) => void;
}

/** Só tarefa aberta e de primeiro nível vira bloco; subtarefa se lê dentro do pai (2.4). */
export function schedulableTasks(tasks: readonly TaskSummary[]): readonly TaskSummary[] {
  return tasks.filter((task) => task.status === 'open' && task.parentId === null);
}

export function TaskSchedulePanel({
  tasks,
  loading,
  error,
  onRetry,
  onSchedule,
}: TaskSchedulePanelProps) {
  const t = useT();
  const titleId = useId();
  const listRef = useRef<HTMLUListElement | null>(null);
  const items = schedulableTasks(tasks);

  /*
   * O `Draggable` escuta o painel inteiro e usa `itemSelector` para achar a tarefa arrastada.
   * Ele não guarda nada: quem cria o bloco é o `drop` do adaptador, que abre o diálogo. Recriar
   * quando a lista muda mantém os ouvintes ligados aos itens novos.
   */
  useEffect(() => {
    const element = listRef.current;
    if (element === null) return;
    const draggable = new Draggable(element, { itemSelector: '[data-task-drag]' });
    return () => {
      draggable.destroy();
    };
  }, [items.length]);

  return (
    <section aria-labelledby={titleId} className="grid gap-2">
      <h2 id={titleId} className="px-1 text-2xs font-medium tracking-wide text-ink-3 uppercase">
        {t('projetosCalendario.panel.title')}
      </h2>

      {error !== null && error !== undefined ? (
        <div role="alert" className="grid justify-items-start gap-2 px-1 py-1 text-sm text-ink-2">
          <p>{t('projetosCalendario.panel.error')}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('projetosCalendario.panel.retry')}
          </Button>
        </div>
      ) : loading ? (
        <p role="status" className="px-1 text-sm text-ink-3">
          {t('projetosCalendario.panel.loading')}
        </p>
      ) : items.length === 0 ? (
        <p className="px-1 text-sm text-ink-3">{t('projetosCalendario.panel.empty')}</p>
      ) : (
        <ul ref={listRef} className="grid gap-0.5">
          {items.map((task) => (
            <li
              key={task.id}
              data-task-drag={task.id}
              className="flex min-h-9 items-center gap-2 rounded-md px-1 transition-[background-color] duration-(--dur-1) ease-soft hover:bg-surface-2"
            >
              <span
                aria-hidden="true"
                className="grid size-6 shrink-0 place-items-center rounded-[7px] bg-area-soft text-area-deep [&_svg]:size-3.5"
              >
                <CalendarClock />
              </span>
              <span className="min-w-0 flex-1 truncate text-md text-ink">
                <bdi>{task.title}</bdi>
              </span>
              <Button
                variant="ghost"
                size="sm"
                className="shrink-0 max-sm:min-h-11"
                aria-label={t('projetosCalendario.panel.scheduleLabel', { title: task.title })}
                onClick={() => {
                  onSchedule(task);
                }}
              >
                {t('projetosCalendario.panel.schedule')}
              </Button>
            </li>
          ))}
        </ul>
      )}

      <p className="px-1 text-sm text-ink-3">{t('projetosCalendario.panel.dragHint')}</p>
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Diálogo
 * ---------------------------------------------------------------------------------------------- */

export interface TimeBlockDialogProps {
  /** Tarefa que vira bloco; o título é o do momento da criação (2.7). */
  readonly task: Pick<TaskSummary, 'id' | 'title' | 'estimateMinutes'>;
  readonly timeZone: string;
  readonly calendars: readonly CalendarSummary[];
  /** Calendário preferido (Configurações); só vale se for local, como a 2.7 manda. */
  readonly defaultCalendarId?: string | null | undefined;
  /** Intervalo inicial: do gesto na grade ou do menu, sempre já com a duração padrão. */
  readonly initial: TaskBlockWindow;
  readonly busy: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSubmit: (input: TaskTimeBlockInput) => void;
}

export function TimeBlockDialog({
  task,
  timeZone,
  calendars,
  defaultCalendarId = null,
  initial,
  busy,
  onOpenChange,
  onSubmit,
}: TimeBlockDialogProps) {
  const t = useT();
  const locals = localCalendars(calendars);
  const [day, setDay] = useState(() => localDay(initial.startAt, timeZone));
  const [time, setTime] = useState(() => timeInZone(initial.startAt, timeZone));
  const [minutes, setMinutes] = useState(() =>
    String(clampBlockMinutes((initial.endAt - initial.startAt) / MINUTE_MS)),
  );
  const [calendarId, setCalendarId] = useState(() => {
    const preferred = locals.find((item) => item.id === defaultCalendarId);
    return (preferred ?? locals[0])?.id ?? '';
  });
  const [error, setError] = useState<string | null>(null);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const startAt = parseZonedDateTimeInput(`${day}T${time}`, timeZone);
    if (startAt === null) {
      setError(t('projetosCalendario.block.invalidDay'));
      return;
    }
    const value = Number(minutes);
    if (!Number.isInteger(value) || value < BLOCK_MIN_MINUTES || value > BLOCK_MAX_MINUTES) {
      setError(t('projetosCalendario.block.invalidDuration'));
      return;
    }
    const calendar = locals.find((item) => item.id === calendarId);
    if (calendarId !== '' && calendar === undefined) {
      setError(t('projetosCalendario.block.invalidCalendar'));
      return;
    }
    setError(null);
    onSubmit({
      startAt,
      endAt: startAt + value * MINUTE_MS,
      ...(calendar === undefined ? {} : { calendarId: calendar.id }),
    });
  };

  return (
    <Dialog open onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')}>
        <form noValidate onSubmit={submit} className="grid gap-4">
          <DialogHeader>
            <DialogTitle>{t('projetosCalendario.block.title')}</DialogTitle>
            <DialogDescription>{t('projetosCalendario.block.description')}</DialogDescription>
          </DialogHeader>

          <Field label={t('projetosCalendario.block.task')}>
            <Input value={task.title} readOnly disabled />
          </Field>

          <div className="grid gap-3 sm:grid-cols-2">
            <Field label={t('projetosCalendario.block.day')}>
              <Input
                type="date"
                value={day}
                disabled={busy}
                onChange={(event) => {
                  setDay(event.target.value);
                }}
              />
            </Field>
            <Field label={t('projetosCalendario.block.start')}>
              <Input
                type="time"
                value={time}
                disabled={busy}
                onChange={(event) => {
                  setTime(event.target.value);
                }}
              />
            </Field>
          </div>

          <Field
            label={t('projetosCalendario.block.duration')}
            help={t('projetosCalendario.block.durationHint')}
            error={error ?? undefined}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={BLOCK_MIN_MINUTES}
              max={BLOCK_MAX_MINUTES}
              step={5}
              value={minutes}
              disabled={busy}
              onChange={(event) => {
                setMinutes(event.target.value);
              }}
            />
          </Field>

          <Field
            label={t('projetosCalendario.block.calendar')}
            help={t('projetosCalendario.block.localOnly')}
          >
            <Select
              value={calendarId}
              disabled={busy || locals.length === 0}
              onChange={(event) => {
                setCalendarId(event.target.value);
              }}
            >
              {locals.map((calendar) => (
                <option key={calendar.id} value={calendar.id}>
                  {calendar.name}
                </option>
              ))}
            </Select>
          </Field>

          <DialogFooter>
            <Button
              variant="secondary"
              type="button"
              disabled={busy}
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={busy} disabled={busy}>
              {t('common.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
