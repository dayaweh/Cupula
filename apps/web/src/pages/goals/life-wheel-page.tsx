import { useT } from '@cupula/i18n/react';
import { Button, Card, EmptyState, Label, PageHeader, Select } from '@cupula/ui';
import { ChevronLeft, ChevronRight, Target } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useLifeAreas } from '../../api/hooks.ts';
import { useLifeWheel, useLifeWheelMonth } from '../../api/life-wheel-hooks.ts';
import { SETTINGS_PATH } from '../../areas.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { LifeWheelEvolution, LifeWheelRadar } from './life-wheel-charts.tsx';
import { LifeWheelDreams } from './life-wheel-dreams.tsx';
import { LifeWheelEvaluation } from './life-wheel-evaluation.tsx';
import { currentMonth, monthLabel, monthOptions, shiftMonth } from './life-wheel-months.ts';
import { useUserTimeZone } from './habit-time-zone.ts';

const EVOLUTION_MONTHS = 12;

export function LifeWheelPage() {
  const t = useT();
  useDocumentTitle(t('goals.wheel.title'));
  const monthId = useId();
  const timeZone = useUserTimeZone();
  const [params] = useSearchParams();
  const focusAreaId = params.get('area') ?? undefined;
  const thisMonth = currentMonth(timeZone);
  const [chosen, setChosen] = useState<string | null>(null);
  const month = chosen ?? thisMonth;
  const areasQuery = useLifeAreas();

  const areas = [...(areasQuery.data?.items ?? [])].sort(
    (a, b) => a.position - b.position || a.createdAt - b.createdAt,
  );
  const ready = areasQuery.isSuccess && areas.length > 0;
  const previousMonth = shiftMonth(month, -1);
  const evolutionStart = shiftMonth(thisMonth, -(EVOLUTION_MONTHS - 1));

  const monthQuery = useLifeWheelMonth(month, ready);
  const previousQuery = useLifeWheelMonth(previousMonth, ready);
  const evolutionQuery = useLifeWheel(evolutionStart, thisMonth, ready);

  const current = monthQuery.data?.items.find((item) => item.month === month);
  const previous = previousQuery.data?.items.find((item) => item.month === previousMonth);
  const atThisMonth = month >= thisMonth;
  const options = monthOptions(thisMonth, month);

  return (
    <div data-area="goals" className="grid min-w-0 gap-6">
      <PageHeader
        title={t('goals.wheel.title')}
        description={t('goals.wheel.description')}
        icon={<Target aria-hidden="true" />}
      />

      {areasQuery.isPending ? (
        <LoadingRows label={t('goals.wheel.loading')} rows={4} />
      ) : areasQuery.isError ? (
        <LoadError
          title={t('goals.wheel.loadFailed')}
          error={areasQuery.error}
          onRetry={() => {
            void areasQuery.refetch();
          }}
        />
      ) : areas.length === 0 ? (
        <Card data-area="goals">
          <EmptyState
            title={t('goals.wheel.empty.title')}
            description={t('goals.wheel.empty.description')}
            action={
              <Button asChild>
                <Link to={`${SETTINGS_PATH}/areas`}>{t('goals.wheel.empty.action')}</Link>
              </Button>
            }
          />
        </Card>
      ) : (
        <>
          <Card data-area="goals" className="grid min-w-0 gap-4">
            <nav
              aria-label={t('areaPanel.viewAreaList')}
              className="flex flex-wrap items-center gap-x-4 gap-y-2"
            >
              {areas.map((item) => (
                <Link
                  key={item.id}
                  to={`/areas/${item.id}`}
                  aria-label={t('areaPanel.viewArea', { area: item.name })}
                  className="text-sm font-medium text-action-ink hover:underline"
                >
                  {t('areaPanel.viewAreaList')}
                </Link>
              ))}
            </nav>
            <div className="flex min-w-0 flex-wrap items-end gap-3">
              <Button
                variant="secondary"
                iconStart={<ChevronLeft aria-hidden="true" />}
                onClick={() => {
                  setChosen(shiftMonth(month, -1));
                }}
              >
                {t('goals.wheel.month.previous')}
              </Button>

              <div className="grid min-w-0 gap-1.5">
                <Label htmlFor={monthId}>{t('goals.wheel.month.label')}</Label>
                <Select
                  id={monthId}
                  className="min-w-0 sm:w-64"
                  value={month}
                  onChange={(event) => {
                    setChosen(event.target.value);
                  }}
                >
                  {options.map((option) => (
                    <option key={option} value={option}>
                      {monthLabel(option, t)}
                    </option>
                  ))}
                </Select>
              </div>

              <Button
                variant="secondary"
                iconEnd={<ChevronRight aria-hidden="true" />}
                disabled={atThisMonth}
                onClick={() => {
                  setChosen(month >= thisMonth ? thisMonth : shiftMonth(month, 1));
                }}
              >
                {t('goals.wheel.month.next')}
              </Button>
            </div>
          </Card>

          {monthQuery.isPending ? (
            <Card data-area="goals">
              <LoadingRows label={t('goals.wheel.loading')} rows={4} />
            </Card>
          ) : monthQuery.isError ? (
            <Card data-area="goals">
              <LoadError
                title={t('goals.wheel.loadFailed')}
                error={monthQuery.error}
                onRetry={() => {
                  void monthQuery.refetch();
                }}
              />
            </Card>
          ) : (
            <>
              <LifeWheelEvaluation
                key={month}
                month={month}
                areas={areas}
                scores={current?.scores ?? []}
                focusAreaId={focusAreaId}
              />
              <LifeWheelDreams areas={areas} counts={monthQuery.data.dreamCounts} />
              <LifeWheelRadar
                month={month}
                previousMonth={previousMonth}
                areas={areas}
                current={current}
                previous={previous}
                previousPending={previousQuery.isPending}
              />
            </>
          )}

          <LifeWheelEvolution
            areas={areas}
            from={evolutionStart}
            to={thisMonth}
            months={evolutionQuery.data?.items ?? []}
            pending={evolutionQuery.isPending}
            error={evolutionQuery.error}
            onRetry={() => {
              void evolutionQuery.refetch();
            }}
          />
        </>
      )}
    </div>
  );
}
