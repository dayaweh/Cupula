import type { GoalStatus } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge } from '@cupula/ui';

/**
 * Status calculado da meta (contrato da fase 4, seção 2.6) nas telas de hábitos e da aba Hoje.
 *
 * O rótulo e o tom vivem num lugar só porque a lista, o cartão da Início e o detalhe do hábito
 * mostram o mesmo status. A cor nunca é o único indício: o texto sempre acompanha.
 */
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
