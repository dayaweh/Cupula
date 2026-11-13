import { cva, type VariantProps } from 'class-variance-authority';
import { Check, Minus } from 'lucide-react';
import {
  Checkbox as CheckboxPrimitive,
  RadioGroup as RadioGroupPrimitive,
  Slider as SliderPrimitive,
  Switch as SwitchPrimitive,
} from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';
import { useFieldControl } from './field.tsx';

const checkboxVariants = cva(
  'peer inline-grid shrink-0 place-items-center border-[1.5px] border-control bg-surface text-on-action ' +
    'transition-[background-color,border-color,scale] duration-(--dur-1) ease-soft ' +
    'hover:border-action active:scale-90 ' +
    'data-[state=checked]:border-action data-[state=checked]:bg-action ' +
    'data-[state=indeterminate]:border-action data-[state=indeterminate]:bg-action ' +
    'aria-invalid:border-danger-ink disabled:pointer-events-none disabled:opacity-50',
  {
    variants: {
      size: { sm: 'size-4 rounded-[5px] [&_svg]:size-3', md: 'size-5 rounded-sm [&_svg]:size-3.5' },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface CheckboxProps
  extends ComponentProps<typeof CheckboxPrimitive.Root>, VariantProps<typeof checkboxVariants> {}

export function Checkbox({ size, className, ...props }: CheckboxProps) {
  return (
    <CheckboxPrimitive.Root className={cn(checkboxVariants({ size }), className)} {...props}>
      <CheckboxPrimitive.Indicator className="group grid place-items-center">
        <Check
          aria-hidden="true"
          strokeWidth={3}
          className="group-data-[state=indeterminate]:hidden"
        />
        <Minus
          aria-hidden="true"
          strokeWidth={3}
          className="hidden group-data-[state=indeterminate]:block"
        />
      </CheckboxPrimitive.Indicator>
    </CheckboxPrimitive.Root>
  );
}

const switchVariants = cva(
  'peer inline-flex shrink-0 items-center rounded-full border-[1.5px] border-control bg-surface-3 ' +
    'transition-[background-color,border-color] duration-(--dur-2) ease-soft ' +
    'hover:border-ink-3 data-[state=checked]:border-action data-[state=checked]:bg-action ' +
    'disabled:pointer-events-none disabled:opacity-50',
  {
    variants: { size: { sm: 'h-5 w-9', md: 'h-6 w-11' } },
    defaultVariants: { size: 'md' },
  },
);

const switchThumbVariants = cva(
  'block translate-x-[3px] rounded-full bg-control shadow-1 ' +
    'transition-[translate,background-color] duration-(--dur-spring) ease-spring ' +
    'data-[state=checked]:bg-on-action',
  {
    variants: {
      size: {
        sm: 'size-3.5 data-[state=checked]:translate-x-[17px]',
        md: 'size-4 data-[state=checked]:translate-x-[23px]',
      },
    },
    defaultVariants: { size: 'md' },
  },
);

export interface SwitchProps
  extends ComponentProps<typeof SwitchPrimitive.Root>, VariantProps<typeof switchVariants> {}

export function Switch({ size, className, ...props }: SwitchProps) {
  return (
    <SwitchPrimitive.Root className={cn(switchVariants({ size }), className)} {...props}>
      <SwitchPrimitive.Thumb className={switchThumbVariants({ size })} />
    </SwitchPrimitive.Root>
  );
}

const radioGroupVariants = cva('grid', {
  variants: {
    orientation: { vertical: 'gap-2.5', horizontal: 'grid-flow-col justify-start gap-5' },
  },
  defaultVariants: { orientation: 'vertical' },
});

export interface RadioGroupProps
  extends
    Omit<ComponentProps<typeof RadioGroupPrimitive.Root>, 'orientation'>,
    VariantProps<typeof radioGroupVariants> {}

export function RadioGroup({ orientation, className, ...props }: RadioGroupProps) {
  const field = useFieldControl();
  return (
    <RadioGroupPrimitive.Root
      orientation={orientation ?? 'vertical'}
      className={cn(radioGroupVariants({ orientation }), className)}
      {...field}
      {...props}
    />
  );
}

const radioVariants = cva(
  'peer inline-grid shrink-0 place-items-center rounded-full border-[1.5px] border-control bg-surface ' +
    'transition-[border-color,scale] duration-(--dur-1) ease-soft hover:border-action active:scale-90 ' +
    'data-[state=checked]:border-action disabled:pointer-events-none disabled:opacity-50',
  {
    variants: { size: { sm: 'size-4', md: 'size-5' } },
    defaultVariants: { size: 'md' },
  },
);

export interface RadioGroupItemProps
  extends ComponentProps<typeof RadioGroupPrimitive.Item>, VariantProps<typeof radioVariants> {}

export function RadioGroupItem({ size, className, ...props }: RadioGroupItemProps) {
  return (
    <RadioGroupPrimitive.Item className={cn(radioVariants({ size }), className)} {...props}>
      <RadioGroupPrimitive.Indicator className="block size-1/2 rounded-full bg-action" />
    </RadioGroupPrimitive.Item>
  );
}

const sliderVariants = cva(
  'relative flex w-full touch-none items-center select-none data-[disabled]:opacity-50',
  {
    variants: { size: { sm: 'h-4', md: 'h-5' } },
    defaultVariants: { size: 'md' },
  },
);

export interface SliderProps
  extends ComponentProps<typeof SliderPrimitive.Root>, VariantProps<typeof sliderVariants> {
  /** Nome acessível de cada alça, na ordem dos valores. */
  thumbLabels: readonly string[];
}

export function Slider({ size, className, thumbLabels, ...props }: SliderProps) {
  return (
    <SliderPrimitive.Root className={cn(sliderVariants({ size }), className)} {...props}>
      <SliderPrimitive.Track className="relative h-1.5 grow overflow-hidden rounded-full bg-control">
        <SliderPrimitive.Range className="absolute h-full rounded-full bg-action" />
      </SliderPrimitive.Track>
      {thumbLabels.map((label) => (
        <SliderPrimitive.Thumb
          key={label}
          aria-label={label}
          className="block size-5 rounded-full border-[1.5px] border-action bg-surface shadow-1 transition-[scale] duration-(--dur-spring) ease-spring hover:scale-110 active:scale-95"
        />
      ))}
    </SliderPrimitive.Root>
  );
}
