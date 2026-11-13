import { cva, type VariantProps } from 'class-variance-authority';
import { Avatar as AvatarPrimitive, Separator as SeparatorPrimitive } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/* ---------- Card ---------- */

const cardVariants = cva('min-w-0 rounded-xl border', {
  variants: {
    variant: {
      /* Cerâmica: o cartão padrão. */
      surface: 'border-line bg-surface shadow-card',
      /* Elevado: no máximo um por tela. */
      raised: 'border-line-strong bg-surface shadow-raised',
      /* Embutido: agrupa sem peso, dentro de outro cartão. */
      inset: 'border-line bg-surface-2',
      /* Só contorno, direto sobre o papel. */
      outline: 'border-line-strong bg-transparent',
    },
    padding: { none: '', md: 'p-card', lg: 'p-[calc(var(--pad-card)*1.4)]' },
    interactive: {
      true: 'transition-[border-color,box-shadow,translate] duration-(--dur-2) ease-soft hover:-translate-y-0.5 hover:border-line-strong hover:shadow-raised',
      false: '',
    },
  },
  defaultVariants: { variant: 'surface', padding: 'md', interactive: false },
});

export interface CardProps extends ComponentProps<'div'>, VariantProps<typeof cardVariants> {}

export function Card({ variant, padding, interactive, className, ...props }: CardProps) {
  return (
    <div className={cn(cardVariants({ variant, padding, interactive }), className)} {...props} />
  );
}

export function CardHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('mb-4 flex items-center gap-3', className)} {...props} />;
}

export function CardTitle({ className, ...props }: ComponentProps<'h3'>) {
  return (
    <h3
      className={cn(
        'min-w-0 flex-1 font-display text-lg leading-snug font-medium text-ink',
        className,
      )}
      {...props}
    />
  );
}

export function CardDescription({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('text-sm text-ink-3', className)} {...props} />;
}

/* ---------- Badge / Tag ---------- */

const badgeVariants = cva(
  'inline-flex max-w-full items-center gap-1.5 font-medium whitespace-nowrap [&_svg]:size-3.5 [&_svg]:shrink-0',
  {
    variants: {
      tone: {
        neutral: 'bg-surface-3 text-ink-2',
        action: 'bg-action-soft text-action-ink',
        area: 'bg-area-soft text-area-deep',
        success: 'bg-success-soft text-success-ink',
        warning: 'bg-warning-soft text-warning-ink',
        danger: 'bg-danger-soft text-danger-ink',
        info: 'bg-info-soft text-info-ink',
        outline: 'border border-line-strong text-ink-2',
      },
      size: { sm: 'h-5 px-2 text-2xs', md: 'h-6 px-2.5 text-xs' },
      shape: { tag: 'rounded-sm', pill: 'rounded-full' },
    },
    defaultVariants: { tone: 'neutral', size: 'md', shape: 'tag' },
  },
);

export interface BadgeProps extends ComponentProps<'span'>, VariantProps<typeof badgeVariants> {}

export function Badge({ tone, size, shape, className, ...props }: BadgeProps) {
  return <span className={cn(badgeVariants({ tone, size, shape }), className)} {...props} />;
}

/* ---------- Avatar ---------- */

const avatarVariants = cva(
  'relative inline-flex shrink-0 overflow-hidden rounded-full bg-area-soft font-semibold text-area-deep select-none',
  {
    variants: {
      size: {
        sm: 'size-7 text-2xs',
        md: 'size-9 text-sm',
        lg: 'size-12 text-base',
        xl: 'size-16 text-xl',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface AvatarProps
  extends
    Omit<ComponentProps<typeof AvatarPrimitive.Root>, 'children'>,
    VariantProps<typeof avatarVariants> {
  /** Nome da pessoa: vira texto alternativo e origem das iniciais. */
  name: string;
  src?: string | undefined;
}

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toLocaleUpperCase('pt-BR');
}

export function Avatar({ name, src, size, className, ...props }: AvatarProps) {
  return (
    <AvatarPrimitive.Root className={cn(avatarVariants({ size }), className)} {...props}>
      {src ? (
        <AvatarPrimitive.Image src={src} alt={name} className="size-full object-cover" />
      ) : null}
      <AvatarPrimitive.Fallback
        role="img"
        aria-label={name}
        className="grid size-full place-items-center"
      >
        <span aria-hidden="true">{initialsOf(name)}</span>
      </AvatarPrimitive.Fallback>
    </AvatarPrimitive.Root>
  );
}

/* ---------- Separator ---------- */

const separatorVariants = cva('shrink-0', {
  variants: {
    orientation: { horizontal: 'h-px w-full', vertical: 'h-full w-px self-stretch' },
    tone: { soft: 'bg-line', strong: 'bg-line-strong' },
  },
  defaultVariants: { orientation: 'horizontal', tone: 'soft' },
});

export interface SeparatorProps
  extends
    Omit<ComponentProps<typeof SeparatorPrimitive.Root>, 'orientation'>,
    VariantProps<typeof separatorVariants> {}

export function Separator({ orientation, tone, className, ...props }: SeparatorProps) {
  return (
    <SeparatorPrimitive.Root
      orientation={orientation ?? 'horizontal'}
      className={cn(separatorVariants({ orientation, tone }), className)}
      {...props}
    />
  );
}

/* ---------- Kbd ---------- */

const kbdVariants = cva(
  'inline-flex items-center justify-center rounded-sm border border-b-2 border-line-strong bg-surface-3 font-sans font-medium whitespace-nowrap text-ink-2',
  {
    variants: { size: { sm: 'h-5 min-w-5 px-1 text-2xs', md: 'h-6 min-w-6 px-1.5 text-xs' } },
    defaultVariants: { size: 'sm' },
  },
);

export interface KbdProps extends ComponentProps<'kbd'>, VariantProps<typeof kbdVariants> {}

export function Kbd({ size, className, ...props }: KbdProps) {
  return <kbd className={cn(kbdVariants({ size }), className)} {...props} />;
}

/* ---------- ScrollArea ---------- */

const scrollAreaVariants = cva('scroll-area min-h-0 min-w-0 rounded-md', {
  variants: {
    axis: {
      y: 'overflow-x-hidden overflow-y-auto',
      x: 'overflow-x-auto overflow-y-hidden',
      both: 'overflow-auto',
    },
  },
  defaultVariants: { axis: 'y' },
});

export interface ScrollAreaProps
  extends ComponentProps<'div'>, VariantProps<typeof scrollAreaVariants> {
  /** Nome da região: quem navega por teclado precisa focá-la para rolar. */
  label: string;
}

/**
 * Região rolável com a barra nativa afinada. O primitivo do Radix injeta um
 * <style> em tempo de execução, o que a CSP do app proíbe.
 */
export function ScrollArea({ axis, label, className, ...props }: ScrollAreaProps) {
  return (
    <div
      role="region"
      aria-label={label}
      tabIndex={0}
      className={cn(scrollAreaVariants({ axis }), className)}
      {...props}
    />
  );
}
