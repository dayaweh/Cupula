import { Check, TriangleAlert } from 'lucide-react';
import { cn } from '@cupula/ui';
import type { ImportStep } from './import-model.tsx';

/**
 * Indicador de etapa e aviso da importação (contrato da fase 5, seções 2.9 e 7.3).
 *
 * O passo atual leva `aria-current="step"` e os passos anteriores podem ser abertos por
 * clique ou teclado; os seguintes ficam desabilitados até o fluxo chegar neles. O aviso é o
 * mesmo bloco para erro do servidor, prévia expirada e mapeamento inválido.
 */

export interface ImportStepItem {
  readonly key: ImportStep;
  readonly label: string;
}

export interface ImportStepIndicatorProps {
  /** Nome acessível da lista de etapas. */
  label: string;
  steps: readonly ImportStepItem[];
  current: ImportStep;
  /** Passos anteriores, que podem ser reabertos sem perder o que já foi preenchido. */
  reachable: readonly ImportStep[];
  onGo: (step: ImportStep) => void;
}

export function ImportStepIndicator({
  label,
  steps,
  current,
  reachable,
  onGo,
}: ImportStepIndicatorProps) {
  const currentIndex = steps.findIndex((step) => step.key === current);

  return (
    <ol aria-label={label} className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
      {steps.map((step, index) => {
        const isCurrent = step.key === current;
        const isDone = index < currentIndex;
        const canOpen = !isCurrent && reachable.includes(step.key);
        return (
          <li
            key={step.key}
            aria-current={isCurrent ? 'step' : undefined}
            className="flex items-center gap-2"
          >
            {index > 0 ? <span aria-hidden="true" className="h-px w-5 bg-line-strong" /> : null}
            <button
              type="button"
              disabled={!canOpen}
              onClick={() => {
                onGo(step.key);
              }}
              className={cn(
                'inline-flex min-h-9 items-center gap-2 rounded-md px-2 text-sm font-medium max-sm:min-h-11',
                isCurrent ? 'bg-area-soft text-area-deep' : 'text-ink-2',
                canOpen && 'hover:bg-surface-3 hover:text-ink',
                !canOpen && !isCurrent && 'cursor-default text-ink-3',
              )}
            >
              <span
                aria-hidden="true"
                className={cn(
                  'grid size-5 shrink-0 place-items-center rounded-full border text-2xs font-semibold',
                  isCurrent || isDone
                    ? 'border-action bg-action text-on-action'
                    : 'border-line-strong text-ink-3',
                )}
              >
                {isDone ? <Check className="size-3" strokeWidth={3} /> : index + 1}
              </span>
              {step.label}
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export interface ImportAlertProps {
  tone?: 'danger' | 'warning';
  title: string;
  description?: string | undefined;
}

const ALERT_TONES = {
  danger: 'border-danger-ink bg-danger-soft text-danger-ink',
  warning: 'border-warning-ink bg-warning-soft text-warning-ink',
} as const;

/** Aviso em bloco, anunciado na hora (`role="alert"`). */
export function ImportAlert({ tone = 'danger', title, description }: ImportAlertProps) {
  return (
    <div
      role="alert"
      className={cn(
        'flex flex-wrap items-start gap-3 rounded-lg border px-3 py-2.5',
        ALERT_TONES[tone],
      )}
    >
      <TriangleAlert aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <div className="grid min-w-0 flex-1 gap-1">
        <p className="text-sm font-medium">{title}</p>
        {description === undefined ? null : <p className="text-sm text-pretty">{description}</p>}
      </div>
    </div>
  );
}
