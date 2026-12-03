import type { EditorBlock, JournalDaySummary } from '@cupula/contracts';
import { formatCurrency, formatTime, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card, CardHeader, CardTitle, useToast } from '@cupula/ui';
import {
  CalendarClock,
  CheckCircle2,
  ChevronDown,
  CircleDollarSign,
  Compass,
  Sprout,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useState } from 'react';
import { newBlockId } from '@cupula/editor';
import { useJournalSummary } from '../../api/journal-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

export interface DayPanelProps {
  readonly day: string;
  readonly onInsert: (blocks: readonly EditorBlock[]) => void;
}

const DAY_TIME_FORMAT = new Map<string, Intl.DateTimeFormat>();

function eventTime(timeZone: string, instant: number): string {
  let formatter = DAY_TIME_FORMAT.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('pt-BR', {
        timeZone,
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return formatTime(instant);
    }
    DAY_TIME_FORMAT.set(timeZone, formatter);
  }
  return formatter.format(new Date(instant));
}

function PanelBlock({
  label,
  icon,
  count,
  children,
}: {
  readonly label: string;
  readonly icon: ReactNode;
  readonly count: number;
  readonly children: ReactNode;
}) {
  return (
    <section
      aria-label={label}
      className="grid gap-2 border-t border-line pt-3 first:border-t-0 first:pt-0"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-1.5 text-xs font-medium text-ink-2">
          <span aria-hidden="true" className="text-ink-3">
            {icon}
          </span>
          {label}
        </h3>
        <span className="text-xs tabular-nums text-ink-3">{count}</span>
      </div>
      {children}
    </section>
  );
}

const COMPACT_QUERY = '(max-width: 1023px)';

function useCompactPanel(): boolean {
  const [compact, setCompact] = useState(
    () => typeof window.matchMedia === 'function' && window.matchMedia(COMPACT_QUERY).matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(COMPACT_QUERY);
    const update = (): void => {
      setCompact(query.matches);
    };
    update();
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  }, []);
  return compact;
}

export function DayPanel({ day, onInsert }: DayPanelProps) {
  const t = useT();
  const { toast } = useToast();
  const summary = useJournalSummary(day);
  const compact = useCompactPanel();
  const [openOverride, setOpenOverride] = useState<boolean | null>(null);
  const open = openOverride ?? !compact;

  const insert = (): void => {
    if (summary.data === undefined) return;
    onInsert(summaryBlocks(summary.data, t));
    toast({ tone: 'success', title: t('journal.panel.inserted') });
  };

  return (
    <aside aria-label={t('journal.panel.label')} className="min-w-0">
      <Card padding="lg" className="grid gap-4">
        {compact ? (
          <button
            type="button"
            aria-expanded={open}
            onClick={() => {
              setOpenOverride(!open);
            }}
            className="flex min-h-11 w-full items-center justify-between gap-2 rounded-sm text-left"
          >
            <span className="font-display text-lg text-ink">{t('journal.panel.label')}</span>
            <span className="flex items-center gap-1.5 text-xs text-ink-3">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-action" />
              {t('journal.panel.live')}
              <ChevronDown
                aria-hidden="true"
                className={`size-4 transition-transform ${open ? 'rotate-180' : ''}`}
              />
            </span>
          </button>
        ) : (
          <CardHeader className="mb-0">
            <CardTitle as="h2" className="flex-1">
              {t('journal.panel.label')}
            </CardTitle>
            <span className="flex items-center gap-1.5 text-xs text-ink-3">
              <span aria-hidden="true" className="size-1.5 rounded-full bg-action" />
              {t('journal.panel.live')}
            </span>
          </CardHeader>
        )}

        {open ? (
          <>
            {summary.isError ? (
              <LoadError
                size="sm"
                title={t('journal.panel.label')}
                error={summary.error}
                onRetry={() => {
                  void summary.refetch();
                }}
              />
            ) : summary.data === undefined ? (
              <LoadingRows label={t('journal.loading')} rows={4} />
            ) : (
              <PanelBody summary={summary.data} />
            )}

            <div className="grid gap-1.5 border-t border-line pt-3">
              <Button
                variant="secondary"
                size="sm"
                disabled={summary.data === undefined}
                onClick={insert}
              >
                {t('journal.panel.insert')}
              </Button>
              <p className="text-xs text-ink-3">{t('journal.panel.insertHint')}</p>
            </div>
          </>
        ) : null}
      </Card>
    </aside>
  );
}

function textBlock(text: string): EditorBlock {
  return {
    type: 'paragraph',
    attrs: { blockId: newBlockId() },
    content: [{ type: 'text', text }],
  };
}

function headingBlock(text: string, level: 2 | 3): EditorBlock {
  return {
    type: 'heading',
    attrs: { blockId: newBlockId(), level },
    content: [{ type: 'text', text }],
  };
}

function listBlock(items: readonly string[]): EditorBlock {
  return {
    type: 'bulletList',
    attrs: { blockId: newBlockId() },
    content: items.map((text) => ({ type: 'listItem', content: [textBlock(text)] })),
  };
}

function summaryBlocks(summary: JournalDaySummary, t: Translate): EditorBlock[] {
  const blocks: EditorBlock[] = [headingBlock(t('journal.summary.title'), 2)];
  const agenda = summary.events.map((event) =>
    event.allDay
      ? `${t('journal.panel.allDay')} ${event.title}`
      : `${eventTime(event.timeZone, event.start)} ${event.title}`,
  );
  if (agenda.length > 0) {
    blocks.push(headingBlock(t('journal.summary.agenda'), 3), listBlock(agenda));
  }
  if (summary.tasksDone.length > 0) {
    blocks.push(
      headingBlock(t('journal.summary.tasks'), 3),
      listBlock(summary.tasksDone.map((task) => task.title)),
    );
  }
  if (summary.habitsDone.length > 0) {
    blocks.push(
      headingBlock(t('journal.summary.habits'), 3),
      listBlock(summary.habitsDone.map((habit) => habit.title)),
    );
  }
  if (summary.finance.totalCents > 0 || summary.finance.topExpenses.length > 0) {
    const money = [
      t('journal.summary.total', { total: formatCurrency(summary.finance.totalCents) }),
    ];
    for (const expense of summary.finance.topExpenses) {
      money.push(`${expense.description}: ${formatCurrency(expense.amountCents)}`);
    }
    blocks.push(headingBlock(t('journal.summary.money'), 3), listBlock(money));
  }
  const also = [
    ...summary.trips.map((trip) =>
      trip.kind === 'start'
        ? t('journal.panel.tripStart', { name: trip.name })
        : t('journal.panel.tripEnd', { name: trip.name }),
    ),
    ...summary.dreams.map((dream) => t('journal.panel.dream', { title: dream.title })),
  ];
  if (also.length > 0) {
    blocks.push(headingBlock(t('journal.summary.also'), 3), listBlock(also));
  }
  return blocks;
}

function PanelBody({ summary }: { readonly summary: JournalDaySummary }) {
  const t = useT();
  return (
    <div className="grid gap-3">
      <PanelBlock
        label={t('journal.panel.agenda')}
        icon={<CalendarClock aria-hidden="true" className="size-3.5" />}
        count={summary.events.length}
      >
        {summary.events.length === 0 ? (
          <p className="text-sm text-ink-3">{t('journal.panel.emptyAgenda')}</p>
        ) : (
          <ul className="grid gap-1">
            {summary.events.map((event) => (
              <li key={`${event.kind}-${event.id}`} className="flex min-w-0 gap-2 text-sm">
                <span className="shrink-0 tabular-nums text-ink-3">
                  {event.allDay
                    ? t('journal.panel.allDay')
                    : eventTime(event.timeZone, event.start)}
                </span>
                <span className="min-w-0 truncate text-ink-2">{event.title}</span>
              </li>
            ))}
          </ul>
        )}
      </PanelBlock>

      <PanelBlock
        label={t('journal.panel.tasks')}
        icon={<CheckCircle2 aria-hidden="true" className="size-3.5" />}
        count={summary.tasksDone.length}
      >
        {summary.tasksDone.length === 0 ? (
          <p className="text-sm text-ink-3">{t('journal.panel.emptyTasks')}</p>
        ) : (
          <ul className="grid gap-1">
            {summary.tasksDone.map((task) => (
              <li key={task.id} className="truncate text-sm text-ink-2">
                {task.title}
              </li>
            ))}
          </ul>
        )}
      </PanelBlock>

      <PanelBlock
        label={t('journal.panel.habits')}
        icon={<Sprout aria-hidden="true" className="size-3.5" />}
        count={summary.habitsDone.length}
      >
        {summary.habitsDone.length === 0 ? (
          <p className="text-sm text-ink-3">{t('journal.panel.emptyHabits')}</p>
        ) : (
          <ul className="grid gap-1">
            {summary.habitsDone.map((habit) => (
              <li key={habit.id} className="truncate text-sm text-ink-2">
                {habit.title}
              </li>
            ))}
          </ul>
        )}
      </PanelBlock>

      <PanelBlock
        label={t('journal.panel.money')}
        icon={<CircleDollarSign aria-hidden="true" className="size-3.5" />}
        count={summary.finance.topExpenses.length}
      >
        {summary.finance.totalCents === 0 && summary.finance.topExpenses.length === 0 ? (
          <p className="text-sm text-ink-3">{t('journal.panel.emptyMoney')}</p>
        ) : (
          <>
            <p className="font-display text-lg text-ink">
              {formatCurrency(summary.finance.totalCents)}
            </p>
            <ul className="grid gap-1">
              {summary.finance.topExpenses.map((expense) => (
                <li
                  key={expense.transactionId}
                  className="flex min-w-0 items-baseline justify-between gap-2 text-sm"
                >
                  <span className="min-w-0 truncate text-ink-2">{expense.description}</span>
                  <span className="shrink-0 tabular-nums text-ink">
                    {formatCurrency(expense.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </PanelBlock>

      <PanelBlock
        label={t('journal.panel.also')}
        icon={<Compass aria-hidden="true" className="size-3.5" />}
        count={summary.trips.length + summary.dreams.length}
      >
        {summary.trips.length === 0 && summary.dreams.length === 0 ? (
          <p className="text-sm text-ink-3">{t('journal.panel.emptyAlso')}</p>
        ) : (
          <ul className="grid gap-1">
            {summary.trips.map((trip) => (
              <li key={`${trip.id}-${trip.kind}`} className="truncate text-sm text-ink-2">
                {trip.kind === 'start'
                  ? t('journal.panel.tripStart', { name: trip.name })
                  : t('journal.panel.tripEnd', { name: trip.name })}
              </li>
            ))}
            {summary.dreams.map((dream) => (
              <li key={dream.id} className="truncate text-sm text-ink-2">
                {t('journal.panel.dream', { title: dream.title })}
              </li>
            ))}
          </ul>
        )}
      </PanelBlock>
    </div>
  );
}
