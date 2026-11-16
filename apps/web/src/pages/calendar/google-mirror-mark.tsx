import type { AgendaOrigin, EventDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { cn } from '@cupula/ui';
import { Cloud } from 'lucide-react';

/*
 * Marca de evento espelhado do Google (contrato da fase 3, seções 7.2, 7.4 e 7.5).
 *
 * A regra da fase 2 continua valendo: ícone e cor nunca são o único indício. A nuvem vem
 * sempre acompanhada do texto — "do Google" por padrão, ou o rótulo que a tela passar — e o
 * conjunto expõe `role="img"` com esse mesmo texto como nome acessível. Quem usa leitor de
 * tela ouve "do Google" uma vez, sem repetir título e marca.
 *
 * A entrada é a **origem**: o `meta.origin` do item do feed (5.2) na grade, o `origin` do
 * calendário na barra lateral e o `origin` do evento no diálogo. Origem ausente ou `local` não
 * desenha nada, então o chip da fase 2 não muda quando o item não vem do Google.
 */

/**
 * Que tipo de espelho é: `event` é evento único (ou série) importado do Google; `instance` é a
 * ocorrência materializada de uma série com regra fora da gramática da Cúpula (2.8).
 */
export type GoogleMirrorKind = 'event' | 'instance';

/** O que a tela precisa saber de um evento que veio do Google (7.4). */
export interface GoogleMirror {
  readonly kind: GoogleMirrorKind;
  /**
   * Última alteração do registro: o `updated` do Google (`externalUpdatedAt`) quando existe,
   * senão o `updatedAt` local. É a data da 7.4, não a da última escrita na Cúpula.
   */
  readonly updatedAt: number;
}

/**
 * O que a decisão precisa do detalhe: os campos que a fase 3 (B6) acrescentou a `EventDetail`
 * (`externalUpdatedAt` e `googleRecurringEventId`), mais a origem.
 */
export type GoogleMirrorSource = Pick<
  EventDetail,
  'origin' | 'updatedAt' | 'externalUpdatedAt' | 'googleRecurringEventId'
>;

/** Detalhe do evento → marca de espelhado; `null` em evento local (7.4). */
export function googleMirrorOf(event: GoogleMirrorSource): GoogleMirror | null {
  if (event.origin !== 'google') return null;
  // 2.8: `rrule` nulo + `googleRecurringEventId` preenchido é a ocorrência materializada de
  // uma série fora da gramática; nulo nos dois é evento único (ou série importada comum).
  const recurringId = event.googleRecurringEventId ?? null;
  return {
    kind: recurringId === null ? 'event' : 'instance',
    updatedAt: event.externalUpdatedAt ?? event.updatedAt,
  };
}

export interface GoogleMirrorMarkProps {
  /** `meta.origin` do feed (5.2), o `origin` do calendário ou o do evento. */
  readonly origin: AgendaOrigin | undefined;
  /** Texto ao lado da nuvem. Sem ele, "do Google". */
  readonly label?: string | undefined;
  readonly className?: string | undefined;
}

/**
 * Nuvem + rótulo. Usada no chip, na barra lateral e no diálogo (7.2 e 7.4); o tamanho e a cor
 * vêm dos tokens de quem chama, nunca de `#RRGGBB` do Google.
 */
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
      {/* O nome acessível é o `aria-label` acima: o texto visível não é lido duas vezes. */}
      <bdi aria-hidden="true" className="min-w-0 truncate">
        {text}
      </bdi>
    </span>
  );
}
