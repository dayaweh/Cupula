import { useT } from '@cupula/i18n/react';
import { Card, CardHeader, CardTitle, EmptyState, cn } from '@cupula/ui';
import { Plus, Sprout } from 'lucide-react';
import { Link, useNavigate } from 'react-router';
import { useHabitToday } from '../../api/habits-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { HabitQuickLog } from '../goals/habit-quick-log.tsx';
import { todayInZone } from '../goals/habit-date.ts';
import { useUserTimeZone } from '../goals/habit-time-zone.ts';

/*
 * Cartão "Hábitos de hoje" da Tela Inicial (contrato da fase 4, seções 7.3, 7.4 e I2).
 *
 * Fica logo abaixo de "Tarefas e rotinas do dia" e usa o **mesmo** registro rápido da aba
 * Hoje: `GET /habits/today` e `POST …/increment` do serviço único. Registrar aqui invalida o
 * dia, as estatísticas do hábito, a agenda e as metas ligadas — a aba Hoje e o feed mostram o
 * valor novo sem recarregar a página (I2).
 *
 * O dia vem do fuso do usuário (`todayInZone`) e é a chave canônica do retrato: o registro
 * rápido muta exatamente esse dia e a tela aplica o valor antes da resposta (REV-4-03).
 *
 * Sem hábito agendado, o vazio é um convite: o atalho cria o primeiro hábito.
 */

export function TodayHabits() {
  const t = useT();
  const navigate = useNavigate();
  const timeZone = useUserTimeZone();
  const day = todayInZone(timeZone);
  const today = useHabitToday(day);
  const items = today.data?.items ?? [];

  return (
    <Card
      padding="lg"
      role="region"
      aria-labelledby="inicio-habitos-titulo"
      data-area="goals"
      className="grid gap-3"
    >
      <CardHeader className="mb-0">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
        >
          <Sprout className="size-5" />
        </span>
        <CardTitle id="inicio-habitos-titulo">{t('home.habits.title')}</CardTitle>
        {today.isSuccess && items.length > 0 ? (
          <span className="text-sm text-ink-3 tabular-nums">
            {t('home.habits.count', { count: items.length })}
          </span>
        ) : null}
      </CardHeader>

      {today.isPending ? (
        <LoadingRows label={t('home.habits.loading')} rows={2} />
      ) : today.isError ? (
        <LoadError
          size="sm"
          title={t('home.habits.errorTitle')}
          error={today.error}
          onRetry={() => {
            void today.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('home.habits.emptyTitle')}
          description={t('home.habits.emptyDescription')}
          action={
            <Link
              to="/metas/habitos?novo=1"
              className={cn(
                'inline-flex min-h-11 items-center gap-1.5 rounded-md bg-action px-3 text-sm font-medium text-on-action',
                'hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
              )}
            >
              <Plus aria-hidden="true" className="size-4" />
              {t('home.habits.emptyAction')}
            </Link>
          }
        />
      ) : (
        <>
          <ul className="grid gap-2">
            {items.map((item) => (
              <li key={item.habitId} className="min-w-0">
                <HabitQuickLog
                  item={item}
                  variant="inline"
                  onOpen={() => {
                    void navigate(`/metas/habitos/${encodeURIComponent(item.habitId)}`);
                  }}
                />
              </li>
            ))}
          </ul>
          <p>
            <Link
              to="/metas/habitos"
              className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
            >
              {t('home.habits.seeAll')}
            </Link>
          </p>
        </>
      )}
    </Card>
  );
}
