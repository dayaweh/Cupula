import type { DreamStatus, ReviewSummary } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';
import { Mountain, Plane, Target } from 'lucide-react';

const DREAM_STATUS_KEYS: Record<DreamStatus, MessageKey> = {
  dreaming: 'review.step3.dreamStatus.dreaming',
  on_the_way: 'review.step3.dreamStatus.on_the_way',
  realized: 'review.step3.dreamStatus.realized',
};

export interface StepChangesProps {
  readonly summary: ReviewSummary;
}

export function StepChanges({ summary }: StepChangesProps) {
  const t = useT();
  const { goals, dreams, trips } = summary;

  return (
    <div className="grid gap-5">
      <section className="grid gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Target aria-hidden="true" className="size-4" />
          {t('review.step3.goals')}
        </h3>
        {goals.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step3.noGoals')}</p>
        ) : (
          <ul className="grid gap-1.5">
            {goals.map((goal) => (
              <li
                key={goal.id}
                className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-sm last:border-0"
              >
                <span className="min-w-0 truncate text-ink">{goal.title}</span>
                <b className="text-ink">
                  {t('review.step3.goalPercent', {
                    percent: `${formatNumber(goal.percent, { maximumFractionDigits: 0 })}%`,
                  })}
                </b>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Mountain aria-hidden="true" className="size-4" />
          {t('review.step3.dreams')}
        </h3>
        {dreams.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step3.noDreams')}</p>
        ) : (
          <ul className="grid gap-1.5">
            {dreams.map((dream) => (
              <li
                key={dream.id}
                className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-sm last:border-0"
              >
                <span className="min-w-0 truncate text-ink">{dream.title}</span>
                <Badge tone="neutral" size="sm">
                  {t(DREAM_STATUS_KEYS[dream.status])}
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="grid gap-2">
        <h3 className="flex items-center gap-1.5 text-sm font-semibold text-ink">
          <Plane aria-hidden="true" className="size-4" />
          {t('review.step3.trips')}
        </h3>
        {trips.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step3.noTrips')}</p>
        ) : (
          <ul className="grid gap-1.5">
            {trips.map((trip) => (
              <li
                key={trip.id}
                className="flex items-baseline justify-between gap-3 border-b border-line pb-1.5 text-sm last:border-0"
              >
                <span className="min-w-0 truncate text-ink">{trip.name}</span>
                <span className="text-xs text-ink-3">
                  {t(
                    trip.moment === 'started'
                      ? 'review.step3.tripStarted'
                      : trip.moment === 'ended'
                        ? 'review.step3.tripEnded'
                        : 'review.step3.tripSoon',
                  )}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
