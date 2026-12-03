import {
  AGENDA_KINDS,
  type AgendaIconName,
  type AgendaKind,
  type AgendaOccurrence,
  type CalendarPalette,
} from '@cupula/contracts';
import { FORMAT_LOCALE, formatNumber, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, cn, useToast, type AreaId } from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  Check,
  FolderKanban,
  Globe,
  ListChecks,
  MapPin,
  Plane,
  SquareCheck,
  Ticket,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useClearFinanceTransaction } from '../../api/finance-hooks.ts';
import { GoogleMirrorMark } from './google-mirror-mark.tsx';

export const AREA_BY_PALETTE = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
} as const satisfies Record<CalendarPalette, AreaId>;

const ICON_BY_NAME = {
  'calendar-days': CalendarDays,
  'square-check': SquareCheck,
  'list-checks': ListChecks,
  'alarm-clock': AlarmClock,
  wallet: Wallet,
  'folder-kanban': FolderKanban,
  'users-round': UsersRound,
  plane: Plane,
  ticket: Ticket,
  'map-pin': MapPin,
} as const satisfies Record<AgendaIconName, LucideIcon>;

const KIND_LABEL_KEY = {
  event: 'calendar.views.kinds.event',
  task: 'calendar.views.kinds.task',
  routine: 'calendar.views.kinds.routine',
  reminder: 'calendar.views.kinds.reminder',
  habit: 'calendar.views.kinds.habit',
  bill: 'finance.calendar.kind',
  project: 'projetos.calendar.kindProject',
  person: 'people.calendar.kindPerson',
  trip: 'travel.agenda.kindTrip',
  trip_reservation: 'travel.agenda.kindReservation',
  trip_item: 'travel.agenda.kindItem',
} as const satisfies Record<AgendaKind, MessageKey>;

const COUNT_KEY = {
  event: 'calendar.views.counts.event',
  task: 'calendar.views.counts.task',
  routine: 'calendar.views.counts.routine',
  reminder: 'calendar.views.counts.reminder',
  habit: 'calendar.views.counts.habit',
  bill: 'finance.calendar.count',
  project: 'projetos.calendar.countProject',
  person: 'people.calendar.count',
  trip: 'travel.agenda.countTrip',
  trip_reservation: 'travel.agenda.countReservation',
  trip_item: 'travel.agenda.countItem',
} as const satisfies Record<AgendaKind, MessageKey>;

function kindLabel(occurrence: AgendaOccurrence, t: Translate): string {
  if (occurrence.kind !== 'person') return t(KIND_LABEL_KEY[occurrence.kind]);
  if (occurrence.meta.personItem === 'birthday') return t('people.calendar.kindBirthday');
  if (occurrence.meta.personItem === 'date') return t('people.calendar.kindDate');
  return t(KIND_LABEL_KEY.person);
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = timeFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, {
      timeZone: 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  timeFormatters.set(timeZone, formatter);
  return formatter;
}

export function timeInZone(instant: number, timeZone: string): string {
  return timeFormatter(timeZone).format(new Date(instant));
}

export function isOccurrenceDone(occurrence: AgendaOccurrence): boolean {
  if (occurrence.kind === 'task') return occurrence.meta.status === 'done';
  if (occurrence.kind === 'habit') return occurrence.meta.done === true;
  if (occurrence.kind === 'event') {
    return occurrence.meta.taskId !== undefined && occurrence.meta.status === 'done';
  }
  return false;
}

export function habitValueLabel(occurrence: AgendaOccurrence): string | null {
  if (occurrence.kind !== 'habit') return null;
  const { value, target, unit } = occurrence.meta;
  if (value === undefined || target === null || target === undefined) return null;
  const current = formatNumber(value, { maximumFractionDigits: 3 });
  const goal = formatNumber(target, { maximumFractionDigits: 3 });
  return unit === null || unit === undefined ? `${current}/${goal}` : `${current}/${goal} ${unit}`;
}

export function isGoogleEvent(occurrence: AgendaOccurrence): boolean {
  return occurrence.kind === 'event' && occurrence.meta.origin === 'google';
}

function stepsLabel(occurrence: AgendaOccurrence, t: Translate): string | null {
  const total = occurrence.meta.totalSteps;
  if (occurrence.kind !== 'routine' || total === undefined || total <= 0) return null;
  return t('calendar.views.steps', { count: total, checked: occurrence.meta.checkedSteps ?? 0 });
}

export function occurrenceWhen(
  occurrence: AgendaOccurrence,
  displayTimeZone: string,
  t: Translate,
): string {
  if (occurrence.allDay) return t('calendar.views.allDay');
  const start = timeInZone(occurrence.start, displayTimeZone);
  const end = timeInZone(occurrence.end, displayTimeZone);
  const range = t('calendar.views.timeRange', { start, end });
  return occurrence.timeZone === displayTimeZone ? range : `${range} (${occurrence.timeZone})`;
}

export function occurrenceSourceLabel(
  occurrence: AgendaOccurrence,
  sourceLabels: ReadonlyMap<string, string> | undefined,
): string | null {
  if (occurrence.sourceId === null || sourceLabels === undefined) return null;
  return sourceLabels.get(occurrence.sourceId) ?? null;
}

export function shortZoneLabel(timeZone: string): string {
  const parts = timeZone.split('/');
  const last = parts.at(-1) ?? timeZone;
  return last.replaceAll('_', ' ');
}

export function internalOccurrenceLink(occurrence: AgendaOccurrence): string | null {
  const link = occurrence.meta.link;
  if (link === null || link === undefined || link.length === 0) return null;
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  if (link.includes('\\') || /\s/.test(link)) return null;
  return link;
}

export interface AgendaItemLabelInput {
  readonly occurrence: AgendaOccurrence;
  readonly displayTimeZone: string;
  readonly sourceLabel?: string | null | undefined;
  readonly t: Translate;
}

export function agendaItemLabel({
  occurrence,
  displayTimeZone,
  sourceLabel,
  t,
}: AgendaItemLabelInput): string {
  const when = occurrenceWhen(occurrence, displayTimeZone, t);
  const kind = kindLabel(occurrence, t);
  const name =
    occurrence.kind === 'event' && sourceLabel !== null && sourceLabel !== undefined
      ? t('calendar.views.itemLabelSource', {
          when,
          title: occurrence.title,
          kind,
          source: sourceLabel,
        })
      : t('calendar.views.itemLabel', { when, title: occurrence.title, kind });

  const parts = [name];
  const steps = stepsLabel(occurrence, t);
  if (steps !== null) parts.push(steps);
  const habitValue = habitValueLabel(occurrence);
  if (habitValue !== null) parts.push(habitValue);
  const projectName = occurrence.meta.projectName;
  if (projectName !== undefined && (occurrence.kind === 'task' || occurrence.kind === 'event')) {
    parts.push(t('projetosCalendario.itemProject', { name: projectName }));
  }
  if (isOccurrenceDone(occurrence)) {
    parts.push(
      t(occurrence.kind === 'habit' ? 'goals.habits.agendaDone' : 'calendar.views.taskDone'),
    );
  }
  if (isGoogleEvent(occurrence)) parts.push(t('calendar.google.mark'));
  return parts.join(', ');
}

export function agendaSummary(items: readonly AgendaOccurrence[], t: Translate): string {
  const counts = new Map<AgendaKind, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const parts: string[] = [];
  for (const kind of AGENDA_KINDS) {
    const count = counts.get(kind) ?? 0;
    if (count > 0) parts.push(t(COUNT_KEY[kind], { count }));
  }
  return parts.length > 0 ? parts.join(', ') : t('calendar.views.counts.empty');
}

export function billDestination(occurrence: AgendaOccurrence): string | null {
  if (occurrence.kind !== 'bill') return null;
  const meta = occurrence.meta;
  if (meta.billOrigin === 'statement') {
    if (meta.accountId === undefined) return null;
    const month = new Date(occurrence.start).toISOString().slice(0, 7);
    return `/financas/contas/${encodeURIComponent(meta.accountId)}?mes=${month}`;
  }
  if (meta.billOrigin === 'recurrence') {
    if (meta.recurrenceId === undefined) return null;
    return `/financas/recorrencias?recorrencia=${encodeURIComponent(meta.recurrenceId)}`;
  }
  if (meta.accountId === undefined) return null;
  return `/financas/contas/${encodeURIComponent(meta.accountId)}`;
}

export interface AgendaItemProps {
  readonly occurrence: AgendaOccurrence;
  readonly displayTimeZone?: string | undefined;
  readonly sourceLabel?: string | null | undefined;
  readonly variant?: 'row' | 'chip' | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onToggle?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onDelete?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly className?: string | undefined;
}

const ROW_CLASSES =
  'flex min-h-11 w-full min-w-0 flex-wrap items-center gap-2.5 rounded-md border border-line bg-surface px-3 py-2 ' +
  '@container text-left text-md text-ink transition-[background-color,border-color] duration-(--dur-1) ease-soft ' +
  'hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-action';

const CHIP_CLASSES =
  'inline-flex min-h-6 max-w-full min-w-0 items-center gap-1.5 rounded-sm bg-area-soft px-2 py-0.5 ' +
  'text-2xs font-medium text-area-deep focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-action';

export function AgendaItem(props: AgendaItemProps) {
  if (props.occurrence.kind === 'bill' && props.variant !== 'chip') {
    return <BillAgendaRow {...props} />;
  }
  return <AgendaRow {...props} />;
}

function AgendaRow({
  occurrence,
  displayTimeZone,
  sourceLabel,
  variant = 'row',
  onOpen,
  onToggle,
  onDelete,
  className,
}: AgendaItemProps) {
  const t = useT();
  const zone = displayTimeZone ?? occurrence.timeZone;
  const foreignZone = !occurrence.allDay && occurrence.timeZone !== zone;
  const done = isOccurrenceDone(occurrence);
  const Icon = ICON_BY_NAME[occurrence.icon];
  const steps = stepsLabel(occurrence, t);
  const habitValue = habitValueLabel(occurrence);
  const label = agendaItemLabel({ occurrence, displayTimeZone: zone, sourceLabel, t });
  const visibleWhen = occurrence.allDay
    ? t('calendar.views.allDay')
    : t('calendar.views.timeRange', {
        start: timeInZone(occurrence.start, zone),
        end: timeInZone(occurrence.end, zone),
      }) + (foreignZone ? ` · ${shortZoneLabel(occurrence.timeZone)}` : '');

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === ' ' && onToggle !== undefined) {
      event.preventDefault();
      onToggle(occurrence);
      return;
    }
    if (event.key === 'Delete' && onDelete !== undefined) {
      event.preventDefault();
      onDelete(occurrence);
    }
  };

  return (
    <button
      type="button"
      data-kind={occurrence.kind}
      data-icon={occurrence.icon}
      data-palette={occurrence.palette}
      data-area={AREA_BY_PALETTE[occurrence.palette]}
      data-done={done ? 'true' : undefined}
      data-foreign-zone={foreignZone ? 'true' : undefined}
      aria-label={label}
      aria-pressed={occurrence.kind === 'task' && onToggle !== undefined ? done : undefined}
      title={
        foreignZone ? t('calendar.views.foreignZone', { zone: occurrence.timeZone }) : undefined
      }
      onClick={() => {
        onOpen?.(occurrence);
      }}
      onKeyDown={handleKeyDown}
      className={cn(variant === 'chip' ? CHIP_CLASSES : ROW_CLASSES, className)}
    >
      <Icon aria-hidden="true" className={variant === 'chip' ? 'size-3' : 'size-4 text-ink-3'} />
      <span className={cn('shrink-0 tabular-nums', variant === 'row' && 'text-ink-2')}>
        {visibleWhen}
      </span>{' '}
      {isGoogleEvent(occurrence) ? <GoogleMirrorMark origin="google" className="shrink-0" /> : null}
      <span
        className={cn(
          'min-w-0 truncate',
          variant === 'row' &&
            'flex-1 font-medium @max-[22rem]:basis-auto @max-[22rem]:whitespace-normal @max-[22rem]:line-clamp-2',
          done && 'line-through opacity-70',
        )}
      >
        <bdi>{occurrence.title}</bdi>
      </span>
      {occurrence.meta.projectName === undefined || occurrence.kind === 'project' ? null : (
        <span
          data-project-name={occurrence.meta.projectId ?? ''}
          className={cn('shrink-0 text-xs text-ink-3', done && 'opacity-70')}
        >
          · <bdi>{occurrence.meta.projectName}</bdi>
        </span>
      )}
      {habitValue === null ? null : (
        <span
          className={cn(
            'shrink-0 tabular-nums',
            variant === 'row' ? 'text-sm text-ink-2' : 'text-2xs',
            done && 'opacity-70',
          )}
        >
          <bdi>{habitValue}</bdi>
        </span>
      )}
      {steps === null ? null : (
        <span className={cn('shrink-0 text-xs', variant === 'row' ? 'text-ink-3' : '')}>
          {steps}
        </span>
      )}
      {done ? (
        <Check
          aria-hidden="true"
          className={variant === 'chip' ? 'size-3 shrink-0' : 'size-4 shrink-0 text-success-ink'}
        />
      ) : null}
      {foreignZone ? <Globe aria-hidden="true" className="size-3 shrink-0 opacity-70" /> : null}
    </button>
  );
}

function BillAgendaRow(props: AgendaItemProps) {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const clear = useClearFinanceTransaction();
  const { occurrence, onOpen } = props;
  const meta = occurrence.meta;
  const income = meta.kind === 'income';
  const canPay = meta.billOrigin === 'planned' || meta.billOrigin === 'recurrence';

  const open = () => {
    const destination = billDestination(occurrence);
    if (destination === null) {
      onOpen?.(occurrence);
      return;
    }
    void navigate(destination);
  };

  const pay = () => {
    if (meta.billOrigin === 'planned' && meta.transactionId !== undefined) {
      clear.mutate(
        { id: meta.transactionId },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('finance.accountDetail.agenda.paid') });
          },
          onError: (error) => {
            notifyError(error, t('finance.accountDetail.agenda.clearFailed'));
          },
        },
      );
      return;
    }
    open();
  };

  return (
    <div className="flex min-w-0 items-stretch gap-1.5">
      <AgendaRow {...props} onOpen={open} className={cn('flex-1', props.className)} />
      {canPay ? (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0 self-center max-sm:min-h-11"
          loading={clear.isPending}
          aria-label={t(
            income
              ? 'finance.accountDetail.agenda.receiveLabel'
              : 'finance.accountDetail.agenda.payLabel',
            { description: occurrence.title },
          )}
          onClick={pay}
        >
          {income
            ? t('finance.accountDetail.agenda.receive')
            : t('finance.accountDetail.agenda.pay')}
        </Button>
      ) : null}
    </div>
  );
}
