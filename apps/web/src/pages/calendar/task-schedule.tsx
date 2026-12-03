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

const MINUTE_MS = 60_000;

export const BLOCK_MIN_MINUTES = LIMITS.projectBlockMinutesMin;
export const BLOCK_MAX_MINUTES = LIMITS.projectBlockMinutesMax;

export const BLOCK_DEFAULT_MINUTES = 30;

export const BLOCK_DEFAULT_HOUR = 9;

export interface TaskBlockWindow {
  readonly startAt: number;
  readonly endAt: number;
}

export function clampBlockMinutes(minutes: number | null | undefined): number {
  if (minutes === null || minutes === undefined || !Number.isFinite(minutes)) {
    return BLOCK_DEFAULT_MINUTES;
  }
  return Math.min(BLOCK_MAX_MINUTES, Math.max(BLOCK_MIN_MINUTES, Math.round(minutes)));
}

export function defaultBlockMinutes(task: Pick<TaskSummary, 'estimateMinutes'>): number {
  return clampBlockMinutes(task.estimateMinutes);
}

export function blockWindowAt(startAt: number, minutes: number): TaskBlockWindow {
  return { startAt, endAt: startAt + clampBlockMinutes(minutes) * MINUTE_MS };
}

function dayAtHour(day: string, hour: number, timeZone: string): number | null {
  return parseZonedDateTimeInput(`${day}T${String(hour).padStart(2, '0')}:00`, timeZone);
}

export function blockWindowFromMenu(
  task: Pick<TaskSummary, 'estimateMinutes'>,
  day: string,
  timeZone: string,
): TaskBlockWindow {
  const startAt = dayAtHour(day, BLOCK_DEFAULT_HOUR, timeZone) ?? Date.now();
  return blockWindowAt(startAt, defaultBlockMinutes(task));
}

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

export function localCalendars(calendars: readonly CalendarSummary[]): readonly CalendarSummary[] {
  return calendars.filter((calendar) => calendar.origin === 'local');
}

export interface TaskSchedulePanelProps {
  readonly tasks: readonly TaskSummary[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly onSchedule: (task: TaskSummary) => void;
}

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

  useEffect(() => {
    const element = listRef.current;
    if (element === null) return;
    const draggable = new Draggable(element, { itemSelector: '[data-task-drag]' });
    return () => {
      draggable.destroy();
    };
  }, [items.length]);

  return (
    <section aria-labelledby={titleId} className="grid grid-cols-1 gap-2">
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
        <ul ref={listRef} className="grid grid-cols-1 gap-0.5">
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

export interface TimeBlockDialogProps {
  readonly task: Pick<TaskSummary, 'id' | 'title' | 'estimateMinutes'>;
  readonly timeZone: string;
  readonly calendars: readonly CalendarSummary[];
  readonly defaultCalendarId?: string | null | undefined;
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
