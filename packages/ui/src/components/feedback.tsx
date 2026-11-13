import { cva, type VariantProps } from 'class-variance-authority';
import { LoaderCircle } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

const spinnerVariants = cva('inline-flex shrink-0 items-center justify-center', {
  variants: {
    size: { sm: '[&_svg]:size-4', md: '[&_svg]:size-5', lg: '[&_svg]:size-7' },
    tone: { current: '', action: 'text-action', muted: 'text-ink-3' },
  },
  defaultVariants: { size: 'md', tone: 'current' },
});

export interface SpinnerProps
  extends Omit<ComponentProps<'span'>, 'children'>, VariantProps<typeof spinnerVariants> {
  /** Texto para leitores de tela. Sem ele o spinner é decorativo. */
  label?: string;
}

export function Spinner({ label, size, tone, className, ...props }: SpinnerProps) {
  const a11y = label ? { role: 'status', 'aria-label': label } : { 'aria-hidden': true };
  return (
    <span className={cn(spinnerVariants({ size, tone }), className)} {...a11y} {...props}>
      <LoaderCircle className="animate-spin" aria-hidden="true" strokeWidth={1.8} />
    </span>
  );
}

const skeletonVariants = cva('block animate-shimmer bg-surface-3', {
  variants: {
    shape: {
      text: 'h-[1em] rounded-sm',
      block: 'rounded-lg',
      circle: 'aspect-square rounded-full',
    },
  },
  defaultVariants: { shape: 'text' },
});

export interface SkeletonProps
  extends ComponentProps<'span'>, VariantProps<typeof skeletonVariants> {}

/** Marcador de conteúdo carregando. Decorativo: anuncie o carregamento no contêiner. */
export function Skeleton({ shape, className, ...props }: SkeletonProps) {
  return (
    <span aria-hidden="true" className={cn(skeletonVariants({ shape }), className)} {...props} />
  );
}
