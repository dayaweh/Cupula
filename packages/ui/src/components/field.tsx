import { cva, type VariantProps } from 'class-variance-authority';
import { Label as LabelPrimitive } from 'radix-ui';
import { createContext, useContext, useId, type ComponentProps, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';

const labelVariants = cva('font-medium text-ink', {
  variants: { size: { sm: 'text-sm', md: 'text-md' } },
  defaultVariants: { size: 'md' },
});

export interface LabelProps
  extends ComponentProps<typeof LabelPrimitive.Root>, VariantProps<typeof labelVariants> {}

export function Label({ size, className, ...props }: LabelProps) {
  return <LabelPrimitive.Root className={cn(labelVariants({ size }), className)} {...props} />;
}

interface FieldContextValue {
  id: string;
  describedBy: string | undefined;
  invalid: boolean;
  required: boolean;
}

const FieldContext = createContext<FieldContextValue | null>(null);

export interface FieldControlProps {
  id?: string;
  'aria-describedby'?: string;
  'aria-invalid'?: true;
  'aria-required'?: true;
}

/**
 * Props de acessibilidade que o controle herda do <Field> em volta.
 * Fora de um Field devolve um objeto vazio.
 */
export function useFieldControl(): FieldControlProps {
  const field = useContext(FieldContext);
  if (!field) return {};
  return {
    id: field.id,
    ...(field.describedBy ? { 'aria-describedby': field.describedBy } : {}),
    ...(field.invalid ? { 'aria-invalid': true } : {}),
    ...(field.required ? { 'aria-required': true } : {}),
  };
}

const fieldVariants = cva('grid min-w-0', {
  variants: { gap: { sm: 'gap-1', md: 'gap-1.5' } },
  defaultVariants: { gap: 'md' },
});

export interface FieldProps
  extends Omit<ComponentProps<'div'>, 'children'>, VariantProps<typeof fieldVariants> {
  label: string;
  /** Texto de ajuda, ligado ao controle por aria-describedby. */
  help?: string | undefined;
  /** Mensagem de erro: marca o controle como inválido e é anunciada. */
  error?: string | undefined;
  required?: boolean;
  /** Complemento do rótulo (ex.: "opcional"). */
  hint?: string | undefined;
  children: ReactNode;
}

/** Rótulo + controle + ajuda + erro, com as ligações de aria feitas. */
export function Field({
  label,
  help,
  error,
  hint,
  required = false,
  gap,
  className,
  children,
  ...props
}: FieldProps) {
  const id = useId();
  const helpId = `${id}-help`;
  const errorId = `${id}-error`;
  const ids = [error ? errorId : null, help ? helpId : null].filter((item) => item !== null);
  const describedBy = ids.length > 0 ? ids.join(' ') : undefined;

  return (
    <FieldContext value={{ id, describedBy, invalid: Boolean(error), required }}>
      <div className={cn(fieldVariants({ gap }), className)} {...props}>
        <div className="flex items-baseline justify-between gap-3">
          <Label htmlFor={id}>{label}</Label>
          {hint ? <span className="text-xs text-ink-3">{hint}</span> : null}
        </div>
        {children}
        {help ? (
          <p id={helpId} className="text-sm text-ink-3">
            {help}
          </p>
        ) : null}
        {error ? (
          <p id={errorId} role="alert" className="text-sm font-medium text-danger-ink">
            {error}
          </p>
        ) : null}
      </div>
    </FieldContext>
  );
}
