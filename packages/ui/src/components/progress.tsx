import { cva, type VariantProps } from 'class-variance-authority';
import { Progress as ProgressPrimitive } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

const tones = {
  action: 'bg-action stroke-action',
  area: 'bg-area-mid stroke-area-mid',
  success: 'bg-success-mid stroke-success-mid',
  warning: 'bg-warning-mid stroke-warning-mid',
  danger: 'bg-danger-mid stroke-danger-mid',
} as const;

const ringTones = {
  action: 'stroke-action',
  area: 'stroke-area-mid',
  success: 'stroke-success-mid',
  warning: 'stroke-warning-mid',
  danger: 'stroke-danger-mid',
} as const;

const trackVariants = cva('relative w-full overflow-hidden rounded-full bg-surface-3', {
  variants: { size: { sm: 'h-1.5', md: 'h-2', lg: 'h-3' } },
  defaultVariants: { size: 'md' },
});

const indicatorVariants = cva('h-full rounded-full', {
  variants: {
    tone: tones,
    indeterminate: {
      true: 'w-2/5 animate-indeterminate',
      false: 'w-full origin-left transition-[scale] duration-(--dur-spring) ease-spring',
    },
  },
  defaultVariants: { tone: 'action', indeterminate: false },
});

function clampRatio(value: number, max: number): number {
  if (!Number.isFinite(value) || max <= 0) return 0;
  return Math.min(1, Math.max(0, value / max));
}

export interface ProgressProps
  extends
    Omit<ComponentProps<typeof ProgressPrimitive.Root>, 'value' | 'max'>,
    VariantProps<typeof trackVariants>,
    Pick<VariantProps<typeof indicatorVariants>, 'tone'> {
  value: number | null;
  max?: number;
  label: string;
}

export function Progress({
  value,
  max = 100,
  label,
  size,
  tone,
  className,
  ...props
}: ProgressProps) {
  const ratio = value === null ? 0 : clampRatio(value, max);
  return (
    <ProgressPrimitive.Root
      value={value === null ? null : ratio * max}
      max={max}
      aria-label={label}
      className={cn(trackVariants({ size }), className)}
      {...props}
    >
      <ProgressPrimitive.Indicator
        className={indicatorVariants({ tone, indeterminate: value === null })}
        style={value === null ? undefined : { scale: `${ratio} 1` }}
      />
    </ProgressPrimitive.Root>
  );
}

const ringVariants = cva('relative inline-grid shrink-0 place-items-center', {
  variants: {
    size: {
      sm: 'size-10 text-2xs',
      md: 'size-14 text-xs',
      lg: 'size-20 text-lg',
    },
  },
  defaultVariants: { size: 'md' },
});

const ringValueVariants = cva(
  'fill-none transition-[stroke-dashoffset] duration-(--dur-spring) ease-spring',
  { variants: { tone: ringTones }, defaultVariants: { tone: 'action' } },
);

export interface ProgressRingProps
  extends
    Omit<ComponentProps<'div'>, 'children'>,
    VariantProps<typeof ringVariants>,
    VariantProps<typeof ringValueVariants> {
  value: number;
  max?: number;
  label: string;
  children?: ReactNode;
}

const RADIUS = 21;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;

export function ProgressRing({
  value,
  max = 100,
  label,
  size,
  tone,
  className,
  children,
  ...props
}: ProgressRingProps) {
  const ratio = clampRatio(value, max);
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={max}
      aria-valuenow={ratio * max}
      className={cn(ringVariants({ size }), className)}
      {...props}
    >
      <svg viewBox="0 0 48 48" aria-hidden="true" className="absolute inset-0 size-full -rotate-90">
        <circle cx="24" cy="24" r={RADIUS} strokeWidth="5" className="fill-none stroke-surface-3" />
        <circle
          cx="24"
          cy="24"
          r={RADIUS}
          strokeWidth="5"
          strokeLinecap="round"
          strokeDasharray={CIRCUMFERENCE}
          strokeDashoffset={CIRCUMFERENCE * (1 - ratio)}
          className={ringValueVariants({ tone })}
        />
      </svg>
      {children !== undefined ? (
        <span className="relative font-semibold text-ink tabular-nums">{children}</span>
      ) : null}
    </div>
  );
}
