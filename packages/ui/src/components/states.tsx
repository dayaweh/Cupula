import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { EmptyIllustration, ErrorIllustration } from '../illustrations/illustrations.tsx';
import { cn } from '../lib/cn.ts';

const stateVariants = cva('mx-auto flex w-full flex-col items-center text-center', {
  variants: {
    size: {
      sm: 'max-w-xs gap-3 py-6 [&_svg.illustration]:w-28',
      md: 'max-w-md gap-4 py-10 [&_svg.illustration]:w-40',
      lg: 'max-w-lg gap-5 py-16 [&_svg.illustration]:w-52',
    },
  },
  defaultVariants: { size: 'md' },
});

const titleVariants = cva('font-display font-medium text-ink', {
  variants: { size: { sm: 'text-lg', md: 'text-xl', lg: 'text-2xl' } },
  defaultVariants: { size: 'md' },
});

export interface EmptyStateProps
  extends Omit<ComponentProps<'div'>, 'title'>, VariantProps<typeof stateVariants> {
  title: string;
  description?: ReactNode;
  /** Ilustração SVG própria. Padrão: a do vazio genérico. `null` tira. */
  illustration?: ReactNode;
  /** Ação principal: um estado vazio é um convite a agir. */
  action?: ReactNode;
}

export function EmptyState({
  title,
  description,
  illustration,
  action,
  size,
  className,
  ...props
}: EmptyStateProps) {
  return (
    <div className={cn(stateVariants({ size }), className)} {...props}>
      {illustration === undefined ? <EmptyIllustration className="illustration" /> : illustration}
      <div className="grid gap-1.5">
        <h2 className={titleVariants({ size })}>{title}</h2>
        {description ? <p className="text-md text-pretty text-ink-2">{description}</p> : null}
      </div>
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}

export interface ErrorStateProps
  extends Omit<ComponentProps<'div'>, 'title'>, VariantProps<typeof stateVariants> {
  title: string;
  description?: ReactNode;
  /** Detalhe técnico (mensagem do erro), mostrado em bloco discreto. */
  details?: string | undefined;
  action?: ReactNode;
}

export function ErrorState({
  title,
  description,
  details,
  action,
  size,
  className,
  ...props
}: ErrorStateProps) {
  return (
    <div role="alert" className={cn(stateVariants({ size }), className)} {...props}>
      <ErrorIllustration className="illustration" />
      <div className="grid gap-1.5">
        <h2 className={titleVariants({ size })}>{title}</h2>
        {description ? <p className="text-md text-pretty text-ink-2">{description}</p> : null}
      </div>
      {details ? (
        <pre className="max-w-full overflow-x-auto rounded-md border border-line bg-code px-3 py-2 text-left font-mono text-xs whitespace-pre-wrap text-ink-2">
          {details}
        </pre>
      ) : null}
      {action ? <div className="mt-1 flex flex-wrap justify-center gap-2">{action}</div> : null}
    </div>
  );
}
