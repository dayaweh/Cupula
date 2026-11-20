import type { GoalStatus } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';

export const GOAL_STATUS_KEY = {
  on_track: 'goals.today.statusOnTrack',
  behind: 'goals.today.statusBehind',
  completed: 'goals.today.statusCompleted',
  no_due: 'goals.today.statusNoDue',
} as const satisfies Record<GoalStatus, MessageKey>;

const TONE = {
  on_track: 'area',
  behind: 'warning',
  completed: 'success',
  no_due: 'neutral',
} as const satisfies Record<GoalStatus, 'area' | 'warning' | 'success' | 'neutral'>;

export function GoalStatusBadge({ status }: { readonly status: GoalStatus }) {
  const t = useT();
  return (
    <Badge tone={TONE[status]} size="sm">
      {t(GOAL_STATUS_KEY[status])}
    </Badge>
  );
}
