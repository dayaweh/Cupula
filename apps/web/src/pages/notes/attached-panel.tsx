import type { PageAttached } from '@cupula/contracts';
import { formatDate, formatDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  Landmark,
  Plane,
  ReceiptText,
  Repeat,
  Sparkles,
  Target,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { Link } from 'react-router';

export function AttachedGroup({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid gap-1.5">
      <h2 className="text-sm font-semibold text-ink-2">{title}</h2>
      {children}
    </div>
  );
}

const LINK_CLASS =
  'flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2 text-md text-ink hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action';

export interface AttachedListsProps {
  readonly attached: PageAttached;
}

export function AttachedLists({ attached }: AttachedListsProps) {
  const t = useT();
  const {
    tasks,
    events,
    reminders,
    habits,
    goals,
    financeAccounts,
    financeTransactions,
    financeRecurrences,
  } = attached;
  const travelTrip = attached.travelTrip ?? null;
  const dreams = attached.dreams ?? [];

  return (
    <>
      {travelTrip === null ? null : (
        <AttachedGroup title={t('notes.attached.trips')}>
          <ul className="grid gap-1.5">
            <li className="min-w-0">
              <Link
                to={`/viagens/${encodeURIComponent(travelTrip.id)}`}
                aria-label={t('notes.attached.openTrip', { title: travelTrip.name })}
                className={LINK_CLASS}
              >
                <Plane aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate">
                  <bdi>{travelTrip.name}</bdi>
                </span>
              </Link>
            </li>
          </ul>
        </AttachedGroup>
      )}

      {dreams.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.dreams')}>
          <ul className="grid gap-1.5">
            {dreams.map((dream) => (
              <li key={dream.id} className="min-w-0">
                <Link
                  to={`/sonhos/sonho/${encodeURIComponent(dream.id)}`}
                  aria-label={t('notes.attached.openDream', { title: dream.title })}
                  className={LINK_CLASS}
                >
                  <Sparkles aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{dream.title}</bdi>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {tasks.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.tasks')}>
          <ul className="grid gap-1.5">
            {tasks.map((task) => (
              <li key={task.id} className="min-w-0">
                <Link
                  to={`/calendario/tarefas?tarefa=${encodeURIComponent(task.id)}`}
                  aria-label={t('notes.attached.openTask', { title: task.title })}
                  className={LINK_CLASS}
                >
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{task.title}</bdi>
                  </span>
                  {task.status === 'done' ? (
                    <Badge tone="neutral" size="sm">
                      {t('notes.attached.done')}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {events.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.events')}>
          <ul className="grid gap-1.5">
            {events.map((event) => (
              <li key={event.id} className="min-w-0">
                <Link
                  to={`/calendario?evento=${encodeURIComponent(event.id)}`}
                  aria-label={t('notes.attached.openEvent', { title: event.title })}
                  className={LINK_CLASS}
                >
                  <CalendarDays aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{event.title}</bdi>
                  </span>
                  <span className="shrink-0 text-sm text-ink-3">
                    {event.allDay && event.startDate !== null
                      ? event.startDate
                      : formatDate(event.startAt)}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {reminders.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.reminders')}>
          <ul className="grid gap-1.5">
            {reminders.map((reminder) => (
              <li
                key={reminder.id}
                className="flex min-h-11 min-w-0 items-center gap-2 rounded-md border border-line bg-surface px-2.5 py-2 text-md text-ink"
              >
                <AlarmClock aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 truncate">
                  <bdi>{reminder.title}</bdi>
                </span>
                <span className="shrink-0 text-sm text-ink-3">
                  {formatDateTime(reminder.dueAt)}
                </span>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {habits.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.habits')}>
          <ul className="grid gap-1.5">
            {habits.map((habit) => (
              <li key={habit.id} className="min-w-0">
                <Link
                  to={`/metas/habitos/${encodeURIComponent(habit.id)}`}
                  aria-label={t('notes.attached.openHabit', { title: habit.title })}
                  className={LINK_CLASS}
                >
                  <Repeat aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{habit.title}</bdi>
                  </span>
                  {habit.archived ? (
                    <Badge tone="neutral" size="sm">
                      {t('notes.attached.archived')}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {goals.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.goals')}>
          <ul className="grid gap-1.5">
            {goals.map((goal) => (
              <li key={goal.id} className="min-w-0">
                <Link
                  to={`/metas/metas/${encodeURIComponent(goal.id)}`}
                  aria-label={t('notes.attached.openGoal', { title: goal.title })}
                  className={LINK_CLASS}
                >
                  <Target aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{goal.title}</bdi>
                  </span>
                  {goal.archived ? (
                    <Badge tone="neutral" size="sm">
                      {t('notes.attached.archived')}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {financeAccounts.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.financeAccounts')}>
          <ul className="grid gap-1.5">
            {financeAccounts.map((account) => (
              <li key={account.id} className="min-w-0">
                <Link
                  to={`/financas/contas/${encodeURIComponent(account.id)}`}
                  aria-label={t('notes.attached.openFinanceAccount', { title: account.title })}
                  className={LINK_CLASS}
                >
                  <Landmark aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{account.title}</bdi>
                  </span>
                  {account.archived ? (
                    <Badge tone="neutral" size="sm">
                      {t('notes.attached.archived')}
                    </Badge>
                  ) : null}
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {financeTransactions.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.financeTransactions')}>
          <ul className="grid gap-1.5">
            {financeTransactions.map((transaction) => (
              <li key={transaction.id} className="min-w-0">
                <Link
                  to={`/financas/lancamentos?lancamento=${encodeURIComponent(transaction.id)}`}
                  aria-label={t('notes.attached.openFinanceTransaction', {
                    title: transaction.title,
                  })}
                  className={LINK_CLASS}
                >
                  <ReceiptText aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{transaction.title}</bdi>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}

      {financeRecurrences.length === 0 ? null : (
        <AttachedGroup title={t('notes.attached.financeRecurrences')}>
          <ul className="grid gap-1.5">
            {financeRecurrences.map((recurrence) => (
              <li key={recurrence.id} className="min-w-0">
                <Link
                  to="/financas/recorrencias"
                  aria-label={t('notes.attached.openFinanceRecurrence', {
                    title: recurrence.title,
                  })}
                  className={LINK_CLASS}
                >
                  <Repeat aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <span className="min-w-0 flex-1 truncate">
                    <bdi>{recurrence.title}</bdi>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </AttachedGroup>
      )}
    </>
  );
}
