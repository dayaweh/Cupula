import type { Focus } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Checkbox, cn } from '@cupula/ui';
import { ChevronRight, Target } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useCompleteTask } from '../../api/agenda-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useFocus } from '../../api/focus-hooks.ts';
import { useProject } from '../../api/projects-hooks.ts';
import { startOfWeek, todayInZone } from '../goals/habit-date.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { useUserTimeZone } from './today-agenda.tsx';
import { HomeCardShell } from './home-card-shell.tsx';
import { isoWeekNumber } from './home-format.ts';

const FOCUS_LIMIT = 5;

function FocusRow({
  item,
  done,
  onComplete,
}: {
  readonly item: Focus;
  readonly done: boolean;
  readonly onComplete: (item: Focus) => void;
}) {
  const t = useT();
  const cupolas = useCupolas();
  const project = useProject(item.projectId ?? '', item.projectId !== null);
  const role =
    project.data === undefined
      ? null
      : (cupolas.data?.items.find((cupola) => cupola.id === project.data.cupolaId)?.role ?? null);
  const reader = role === 'viewer';
  const waiting = item.projectId !== null && project.isPending;

  return (
    <li className="min-w-0">
      <div className="flex min-w-0 items-center gap-2">
        <Checkbox
          checked={done}
          disabled={done || reader || waiting}
          aria-label={
            done
              ? t('home.focus.reopen', { title: item.title })
              : t('home.focus.complete', { title: item.title })
          }
          onCheckedChange={(checked) => {
            if (checked === true && !done) onComplete(item);
          }}
        />
        <span
          className={cn(
            'min-w-0 flex-1 truncate text-sm text-ink',
            done && 'text-ink-3 line-through',
          )}
        >
          <bdi>{item.title}</bdi>
        </span>
        {reader ? (
          <Badge tone="outline" size="sm">
            {t('home.focus.reader')}
          </Badge>
        ) : null}
      </div>
    </li>
  );
}

export function TodayFocus() {
  const t = useT();
  const timeZone = useUserTimeZone();
  const today = todayInZone(timeZone);
  const weekStart = startOfWeek(today, 1);
  const focus = useFocus(weekStart);
  const complete = useCompleteTask();
  const notifyError = useErrorToast();
  const [doneIds, setDoneIds] = useState<ReadonlySet<string>>(() => new Set());

  const completeTask = (item: Focus) => {
    complete.mutate(
      { id: item.id, input: { baseRevision: item.revision } },
      {
        onSuccess: () => {
          setDoneIds((current) => new Set([...current, item.id]));
        },
        onError: (error) => {
          notifyError(error, t('home.focus.failed'));
        },
      },
    );
  };

  if (focus.isPending) {
    return (
      <HomeCardShell
        id="foco"
        title={t('home.focus.title')}
        icon={<Target aria-hidden="true" className="size-5" />}
        area="goals"
      >
        <LoadingRows label={t('home.focus.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (focus.isError) {
    return (
      <HomeCardShell
        id="foco"
        title={t('home.focus.title')}
        icon={<Target aria-hidden="true" className="size-5" />}
        area="goals"
      >
        <LoadError
          size="sm"
          title={t('home.focus.errorTitle')}
          error={focus.error}
          onRetry={() => {
            void focus.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  const items = focus.data.items;
  if (items.length === 0) return null;

  const visible = items.slice(0, FOCUS_LIMIT);
  const extra = items.length - visible.length;

  return (
    <HomeCardShell
      id="foco"
      title={t('home.focus.title')}
      icon={<Target aria-hidden="true" className="size-5" />}
      area="goals"
      meta={
        <span className="flex shrink-0 items-center gap-1.5 text-sm text-ink-3 tabular-nums">
          {extra > 0 ? (
            <Badge
              tone="neutral"
              size="sm"
              aria-label={t('home.focus.moreLabel', { count: extra })}
            >
              {t('home.focus.more', { count: extra })}
            </Badge>
          ) : null}
          {t('home.focus.count', {
            count: Math.min(items.length, FOCUS_LIMIT),
            limit: FOCUS_LIMIT,
          })}
        </span>
      }
      footer={
        <Link
          to="/projetos/tarefas?foco=1"
          className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          {t('home.focus.seeAll')}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      <p className="text-xs text-ink-3">
        {t('home.focus.week', { week: isoWeekNumber(weekStart) })}
      </p>
      <ul className="grid gap-2">
        {visible.map((item) => (
          <FocusRow
            key={item.id}
            item={item}
            done={item.status === 'done' || doneIds.has(item.id)}
            onComplete={completeTask}
          />
        ))}
      </ul>
    </HomeCardShell>
  );
}
