import type { Goal } from '@cupula/contracts';
import { formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { ProgressRing } from '@cupula/ui';
import { ChevronRight, Target } from 'lucide-react';
import { Link } from 'react-router';
import { useHomeGoals } from '../../api/home-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HomeCardShell } from './home-card-shell.tsx';

const DAY_KEY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function dueLabel(day: string): string {
  const match = DAY_KEY.exec(day);
  if (match === null) return day;
  const [, year, month, date] = match;
  return formatDate(Date.UTC(Number(year), Number(month) - 1, Number(date), 12));
}

function GoalRow({ goal }: { readonly goal: Goal }) {
  const t = useT();
  const percent = Math.round(goal.progress.percent);
  return (
    <li className="flex min-w-0 items-center gap-3">
      <ProgressRing size="sm" value={goal.progress.percent} label={goal.title} tone="area">
        {t('home.goals.percent', { percent })}
      </ProgressRing>
      <div className="grid min-w-0">
        <bdi className="truncate text-sm font-medium text-ink">{goal.title}</bdi>
        <span className="text-xs text-ink-3">
          {goal.dueDay === null
            ? t('home.goals.noDue')
            : t('home.goals.due', { day: dueLabel(goal.dueDay) })}
        </span>
      </div>
    </li>
  );
}

export function TodayGoals() {
  const t = useT();
  const goals = useHomeGoals();

  if (goals.isPending) {
    return (
      <HomeCardShell
        id="metas"
        title={t('home.goals.title')}
        icon={<Target aria-hidden="true" className="size-5" />}
        area="goals"
      >
        <LoadingRows label={t('home.goals.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (goals.isError) {
    return (
      <HomeCardShell
        id="metas"
        title={t('home.goals.title')}
        icon={<Target aria-hidden="true" className="size-5" />}
        area="goals"
      >
        <LoadError
          size="sm"
          title={t('home.goals.errorTitle')}
          error={goals.error}
          onRetry={() => {
            void goals.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  const items = goals.data.items;
  if (items.length === 0) return null;

  return (
    <HomeCardShell
      id="metas"
      title={t('home.goals.title')}
      icon={<Target aria-hidden="true" className="size-5" />}
      area="goals"
      footer={
        <Link
          to="/metas/metas"
          className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          {t('home.goals.open')}
          <ChevronRight aria-hidden="true" className="size-4" />
        </Link>
      }
    >
      <ul className="grid gap-3">
        {items.map((goal) => (
          <GoalRow key={goal.id} goal={goal} />
        ))}
      </ul>
    </HomeCardShell>
  );
}
