import { cva, type VariantProps } from 'class-variance-authority';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

export const AREA_IDS = [
  'home',
  'calendar',
  'notes',
  'goals',
  'finance',
  'projects',
  'people',
  'travel',
  'dreams',
] as const;
export type AreaId = (typeof AREA_IDS)[number];

/* ---------- AreaSeal: o selo com o ícone da área ---------- */

const sealVariants = cva(
  'inline-grid shrink-0 place-items-center bg-area-soft text-area-deep [&_svg]:shrink-0',
  {
    variants: {
      size: {
        sm: 'size-7 rounded-[9px] [&_svg]:size-[18px]',
        md: 'size-9 rounded-md [&_svg]:size-5',
        lg: 'size-12 rounded-lg [&_svg]:size-6',
      },
    },
    defaultVariants: { size: 'sm' },
  },
);

export interface AreaSealProps extends ComponentProps<'span'>, VariantProps<typeof sealVariants> {
  area?: AreaId;
}

export function AreaSeal({ area, size, className, ...props }: AreaSealProps) {
  return <span data-area={area} className={cn(sealVariants({ size }), className)} {...props} />;
}

/* ---------- PageHeader ---------- */

const headerVariants = cva('flex flex-wrap items-start gap-x-6 gap-y-4', {
  variants: { spacing: { md: 'mb-8', lg: 'mb-12' } },
  defaultVariants: { spacing: 'md' },
});

const headingVariants = cva('font-display font-normal text-balance text-ink', {
  variants: {
    scale: {
      page: 'text-3xl tracking-snug sm:text-4xl',
      /* Corpo editorial: só para a saudação da Tela Inicial. */
      editorial: 'text-4xl leading-tight font-light tracking-display sm:text-5xl',
    },
  },
  defaultVariants: { scale: 'page' },
});

export interface PageHeaderProps
  extends
    Omit<ComponentProps<'header'>, 'title'>,
    VariantProps<typeof headerVariants>,
    VariantProps<typeof headingVariants> {
  title: string;
  description?: ReactNode;
  /** Ícone da página, mostrado num selo na cor da área atual. */
  icon?: ReactNode;
  actions?: ReactNode;
}

export function PageHeader({
  title,
  description,
  icon,
  actions,
  spacing,
  scale,
  className,
  ...props
}: PageHeaderProps) {
  return (
    <header className={cn(headerVariants({ spacing }), className)} {...props}>
      <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
        {icon ? (
          <AreaSeal size="lg" className="mt-0.5" aria-hidden="true">
            {icon}
          </AreaSeal>
        ) : null}
        <div className="grid min-w-0 gap-1.5">
          <h1 className={headingVariants({ scale })}>{title}</h1>
          {description ? (
            <p className="max-w-[60ch] text-base text-pretty text-ink-2">{description}</p>
          ) : null}
        </div>
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2">{actions}</div> : null}
    </header>
  );
}

/* ---------- AreaAtmosphere ---------- */

const atmosphereVariants = cva(
  'area-atmosphere pointer-events-none absolute inset-x-0 top-0 -z-10',
  {
    variants: {
      /* A atmosfera é luz no papel, não fundo colorido: as duas são contidas. */
      intensity: { whisper: 'opacity-60', soft: 'opacity-100' },
      reach: { short: 'h-72', tall: 'h-[min(70vh,34rem)]' },
    },
    defaultVariants: { intensity: 'soft', reach: 'tall' },
  },
);

export interface AreaAtmosphereProps
  extends Omit<ComponentProps<'div'>, 'children'>, VariantProps<typeof atmosphereVariants> {
  area: AreaId;
}

/**
 * Lavagem suave na cor-assinatura da área, no topo do contêiner (que precisa
 * ser `relative` e criar contexto de empilhamento). Ao trocar `area` no mesmo
 * elemento, a cor transiciona.
 */
export function AreaAtmosphere({
  area,
  intensity,
  reach,
  className,
  ...props
}: AreaAtmosphereProps) {
  return (
    <div
      aria-hidden="true"
      data-area={area}
      className={cn(atmosphereVariants({ intensity, reach }), className)}
      {...props}
    />
  );
}
