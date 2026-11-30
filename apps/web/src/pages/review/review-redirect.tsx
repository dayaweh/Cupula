import { useT } from '@cupula/i18n/react';
import { Navigate } from 'react-router';
import { usePendingReview } from '../../api/reviews-hooks.ts';
import { todayInZone } from '../goals/habit-date.ts';
import { useUserTimeZone } from '../goals/habit-time-zone.ts';
import { weekStartOf } from './week.ts';

export function ReviewRedirect() {
  const t = useT();
  const timeZone = useUserTimeZone();
  const pending = usePendingReview();
  const current = weekStartOf(todayInZone(timeZone));

  if (pending.isPending) {
    return <p className="text-sm text-ink-3">{t('review.redirect.loading')}</p>;
  }

  return <Navigate to={`/revisao/${pending.data?.weekStart ?? current}`} replace />;
}
