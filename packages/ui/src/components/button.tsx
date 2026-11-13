import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { Spinner } from './feedback.tsx';

const base =
  'inline-flex shrink-0 items-center justify-center gap-2 rounded-md font-medium whitespace-nowrap select-none ' +
  'transition-[background-color,border-color,color,box-shadow,scale] duration-(--dur-1) ease-soft ' +
  'active:scale-[0.97] disabled:pointer-events-none disabled:opacity-50 ' +
  'aria-busy:pointer-events-none [&_svg]:shrink-0';

const tones = {
  primary: 'bg-action text-on-action shadow-1 hover:bg-action-strong',
  secondary:
    'border border-line-strong bg-surface text-ink shadow-relief hover:border-control hover:bg-surface-2',
  ghost: 'text-ink-2 hover:bg-surface-3 hover:text-ink',
  danger: 'bg-danger text-on-danger shadow-1 hover:bg-danger-strong',
} as const;

export const buttonVariants = cva(base, {
  variants: {
    variant: tones,
    size: {
      sm: 'h-control-sm px-3 text-sm [&_svg]:size-4',
      md: 'h-control-md px-4 text-md [&_svg]:size-4',
      lg: 'h-control-lg px-5 text-base [&_svg]:size-5',
    },
  },
  defaultVariants: { variant: 'primary', size: 'md' },
});

export interface ButtonProps extends ComponentProps<'button'>, VariantProps<typeof buttonVariants> {
  /** Renderiza o filho (ex.: um link) com a aparência de botão. */
  asChild?: boolean;
  loading?: boolean;
  iconStart?: ReactNode;
  iconEnd?: ReactNode;
}

export function Button({
  asChild = false,
  loading = false,
  iconStart,
  iconEnd,
  variant,
  size,
  className,
  children,
  type,
  ...props
}: ButtonProps) {
  const classes = cn(buttonVariants({ variant, size }), className);
  if (asChild) {
    return (
      <Slot.Root className={classes} {...props}>
        {children}
      </Slot.Root>
    );
  }
  return (
    <button type={type ?? 'button'} className={classes} aria-busy={loading || undefined} {...props}>
      {loading ? <Spinner size="sm" /> : iconStart}
      {children}
      {iconEnd}
    </button>
  );
}

export const iconButtonVariants = cva(base, {
  variants: {
    variant: tones,
    size: {
      sm: 'size-control-sm [&_svg]:size-4',
      md: 'size-control-md [&_svg]:size-5',
      lg: 'size-control-lg [&_svg]:size-5',
    },
  },
  defaultVariants: { variant: 'ghost', size: 'md' },
});

export interface IconButtonProps
  extends Omit<ComponentProps<'button'>, 'aria-label'>, VariantProps<typeof iconButtonVariants> {
  /** Nome acessível: o botão não tem texto visível. */
  label: string;
  loading?: boolean;
}

export function IconButton({
  label,
  loading = false,
  variant,
  size,
  className,
  children,
  type,
  ...props
}: IconButtonProps) {
  return (
    <button
      type={type ?? 'button'}
      aria-label={label}
      aria-busy={loading || undefined}
      className={cn(iconButtonVariants({ variant, size }), className)}
      {...props}
    >
      {loading ? <Spinner size="sm" /> : children}
    </button>
  );
}
