import { cva, type VariantProps } from 'class-variance-authority';
import { ChevronDown } from 'lucide-react';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';
import { useFieldControl } from './field.tsx';

const control =
  'w-full min-w-0 rounded-md border border-control bg-surface text-ink shadow-relief ' +
  'transition-[border-color,box-shadow,background-color] duration-(--dur-1) ease-soft ' +
  'placeholder:text-ink-3 hover:border-ink-3 focus-visible:border-action ' +
  'aria-invalid:border-danger-ink disabled:cursor-not-allowed disabled:opacity-55 ' +
  'read-only:bg-surface-2';

export const inputVariants = cva(control, {
  variants: {
    size: {
      sm: 'h-control-sm px-2.5 text-sm',
      md: 'h-control-md px-3 text-md',
      lg: 'h-control-lg px-3.5 text-base',
    },
  },
  defaultVariants: { size: 'md' },
});

export interface InputProps
  extends Omit<ComponentProps<'input'>, 'size'>, VariantProps<typeof inputVariants> {}

export function Input({ size, className, type, ...props }: InputProps) {
  const field = useFieldControl();
  return (
    <input
      type={type ?? 'text'}
      className={cn(inputVariants({ size }), className)}
      {...field}
      {...props}
    />
  );
}

const textareaVariants = cva(`${control} block resize-y py-2 leading-normal`, {
  variants: {
    size: {
      sm: 'min-h-16 px-2.5 text-sm',
      md: 'min-h-24 px-3 text-md',
      lg: 'min-h-32 px-3.5 text-base',
    },
  },
  defaultVariants: { size: 'md' },
});

export interface TextareaProps
  extends ComponentProps<'textarea'>, VariantProps<typeof textareaVariants> {}

export function Textarea({ size, className, ...props }: TextareaProps) {
  const field = useFieldControl();
  return <textarea className={cn(textareaVariants({ size }), className)} {...field} {...props} />;
}

// O <select> nunca é "read-only": sem isso o fundo de leitura valeria sempre.
const selectVariants = cva(`${control} select-native appearance-none pr-9 read-only:bg-surface`, {
  variants: {
    size: {
      sm: 'h-control-sm pl-2.5 text-sm',
      md: 'h-control-md pl-3 text-md',
      lg: 'h-control-lg pl-3.5 text-base',
    },
  },
  defaultVariants: { size: 'md' },
});

export interface SelectProps
  extends Omit<ComponentProps<'select'>, 'size'>, VariantProps<typeof selectVariants> {}

/**
 * Seleção sobre o <select> nativo. O primitivo do Radix injeta um <style> em
 * tempo de execução, o que a CSP do app proíbe; o nativo ainda dá o melhor
 * comportamento em teclado, leitor de tela e celular.
 */
export function Select({ size, className, children, ...props }: SelectProps) {
  const field = useFieldControl();
  return (
    <span className="relative block min-w-0">
      <select className={cn(selectVariants({ size }), className)} {...field} {...props}>
        {children}
      </select>
      <ChevronDown
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-ink-3"
      />
    </span>
  );
}
