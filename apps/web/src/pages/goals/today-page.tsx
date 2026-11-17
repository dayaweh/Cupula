import { useT } from '@cupula/i18n/react';
import { Button, Card, EmptyState, ProgressRing, cn } from '@cupula/ui';
import { ArrowRight, Plus, Sprout, Target } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useHabitToday } from '../../api/habits-hooks.ts';
import { useGoals } from '../../api/goals-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { GoalStatusBadge } from './habit-goal-status.tsx';
import { HabitQuickLog } from './habit-quick-log.tsx';
import { todayInZone } from './habit-date.ts';
import { useUserTimeZone } from './habit-time-zone.ts';

/*
 * Aba **Hoje** de Metas e Hábitos (contrato da fase 4, seções 7.1, 7.3 e 7.4).
 *
 * De um lado, os hábitos agendados para hoje com o registro rápido (um toque, otimista, com
 * desfazer); do outro, o resumo das metas ativas — título, percentual e status calculado pelo
 * servidor (2.6) —, cada uma com o caminho para o detalhe. É a tela do critério de pronto:
 * registrar pela Início ou daqui é o mesmo serviço e as duas telas andam juntas (I2).
 *
 * O dia é o do fuso do usuário e a chave canônica de `['habits','today',dia]` (REV-4-03 e
 * REV-4-20): o toque aplica o valor no mesmo retrato que a tela lê.
 */

export function GoalsTodayPage() {
  const t = useT();
  const navigate = useNavigate();
  const timeZone = useUserTimeZone();
  const day = todayInZone(timeZone);
  const today = useHabitToday(day);
  const goals = useGoals();

  const items = today.data?.items ?? [];
  const goalsItems = goals.data?.items ?? [];

  return (
    <div data-area="goals" className="grid gap-8">
      <header className="flex flex-wrap items-start justify-between gap-3">
        <div className="grid gap-1">
          <h2 className="font-display text-2xl leading-snug font-medium text-ink">
            {t('goals.today.heading')}
          </h2>
          <p className="max-w-[60ch] text-md text-pretty text-ink-2">{t('goals.today.lead')}</p>
        </div>
        <Button asChild variant="secondary" className="max-sm:min-h-11">
          <Link to="/metas/habitos">
            {t('goals.today.seeAllHabits')}
            <ArrowRight aria-hidden="true" />
          </Link>
        </Button>
      </header>

      <section aria-labelledby="hoje-habitos" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3
            id="hoje-habitos"
            className="flex items-center gap-2 font-display text-xl leading-snug font-medium text-ink"
          >
            <Sprout aria-hidden="true" className="size-5 text-ink-3" />
            {t('goals.today.habitsTitle')}
          </h3>
          {today.isSuccess && items.length > 0 ? (
            <p className="text-sm text-ink-3 tabular-nums">
              {t('goals.today.habitsCount', { count: items.length })}
            </p>
          ) : null}
        </div>

        {today.isPending ? (
          <LoadingRows label={t('goals.today.habitsLoading')} rows={3} />
        ) : today.isError ? (
          <LoadError
            title={t('goals.today.habitsErrorTitle')}
            error={today.error}
            onRetry={() => {
              void today.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="sm"
            title={t('goals.today.habitsEmptyTitle')}
            description={t('goals.today.habitsEmptyDescription')}
            action={
              <Button asChild className="max-sm:min-h-11">
                <Link to="/metas/habitos?novo=1">
                  <Plus aria-hidden="true" />
                  {t('goals.today.habitsEmptyAction')}
                </Link>
              </Button>
            }
          />
        ) : (
          <ul className="grid gap-2">
            {items.map((item) => (
              <li key={item.habitId} className="min-w-0">
                <HabitQuickLog
                  item={item}
                  variant="card"
                  onOpen={() => {
                    void navigate(`/metas/habitos/${encodeURIComponent(item.habitId)}`);
                  }}
                />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section aria-labelledby="hoje-metas" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h3
            id="hoje-metas"
            className="flex items-center gap-2 font-display text-xl leading-snug font-medium text-ink"
          >
            <Target aria-hidden="true" className="size-5 text-ink-3" />
            {t('goals.today.goalsTitle')}
          </h3>
          <Link
            to="/metas/metas"
            className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-ink-2 hover:text-ink focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
          >
            {t('goals.today.seeAllGoals')}
            <ArrowRight aria-hidden="true" className="size-4" />
          </Link>
        </div>

        {goals.isPending ? (
          <LoadingRows label={t('goals.today.goalsLoading')} rows={2} />
        ) : goals.isError ? (
          <LoadError
            title={t('goals.today.goalsErrorTitle')}
            error={goals.error}
            onRetry={() => {
              void goals.refetch();
            }}
          />
        ) : goalsItems.length === 0 ? (
          <Card variant="inset" className="grid gap-2">
            <p className="text-md text-ink-2">
              <span className="block font-medium text-ink">{t('goals.today.goalsEmptyTitle')}</span>{' '}
              {t('goals.today.goalsEmptyDescription')}
            </p>
            <p>
              <Link
                to="/metas/metas"
                className="inline-flex min-h-11 items-center gap-1 rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
              >
                {t('goals.today.goalsEmptyAction')}
              </Link>
            </p>
          </Card>
        ) : (
          <ul className="grid gap-2">
            {goalsItems.map((goal) => {
              const percent = Math.round(goal.progress.percent);
              return (
                <li key={goal.id} className="min-w-0">
                  <Link
                    to={`/metas/metas/${encodeURIComponent(goal.id)}`}
                    className={cn(
                      'flex min-h-11 min-w-0 flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-line bg-surface px-3 py-2',
                      'hover:border-line-strong focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
                    )}
                  >
                    <ProgressRing
                      size="sm"
                      tone="area"
                      value={percent}
                      label={t('goals.today.goalProgress', { title: goal.title })}
                      className="text-2xs"
                    >
                      {percent}%
                    </ProgressRing>
                    <span className="min-w-0 flex-1 text-md font-medium break-words text-ink">
                      <bdi>{goal.title}</bdi>
                    </span>
                    <GoalStatusBadge status={goal.progress.status} />
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
