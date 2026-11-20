import type { AgendaOrigin, EventDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { cn } from '@cupula/ui';
import { Cloud } from 'lucide-react';

export type GoogleMirrorKind = 'event' | 'instance';

export interface GoogleMirror {
  readonly kind: GoogleMirrorKind;
  readonly updatedAt: number;
}

export type GoogleMirrorSource = Pick<
  EventDetail,
  'origin' | 'updatedAt' | 'externalUpdatedAt' | 'googleRecurringEventId'
>;

export function googleMirrorOf(event: GoogleMirrorSource): GoogleMirror | null {
  if (event.origin !== 'google') return null;
  const recurringId = event.googleRecurringEventId ?? null;
  return {
    kind: recurringId === null ? 'event' : 'instance',
    updatedAt: event.externalUpdatedAt ?? event.updatedAt,
  };
}

export interface GoogleMirrorMarkProps {
  readonly origin: AgendaOrigin | undefined;
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}

export function GoogleMirrorMark({ origin, label, className }: GoogleMirrorMarkProps) {
  const t = useT();
  if (origin !== 'google') return null;
  const text = label ?? t('calendar.google.mark');
  return (
    <span
      role="img"
      aria-label={text}
      data-google-mark=""
      className={cn(
        'inline-flex min-w-0 max-w-full items-center gap-1 align-middle text-2xs font-medium text-ink-3',
        className,
      )}
    >
      <Cloud aria-hidden="true" className="size-3.5 shrink-0" />
      <bdi aria-hidden="true" className="min-w-0 truncate">
        {text}
      </bdi>
    </span>
  );
}
