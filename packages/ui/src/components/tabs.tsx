import { cva, type VariantProps } from 'class-variance-authority';
import { Tabs as TabsPrimitive } from 'radix-ui';
import { createContext, useContext, type ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

type TabsLook = 'underline' | 'pill';
const TabsLookContext = createContext<TabsLook>('underline');

export interface TabsProps extends ComponentProps<typeof TabsPrimitive.Root> {
  look?: TabsLook;
}

export function Tabs({ look = 'underline', className, ...props }: TabsProps) {
  return (
    <TabsLookContext value={look}>
      <TabsPrimitive.Root className={cn('grid min-w-0 gap-4', className)} {...props} />
    </TabsLookContext>
  );
}

const listVariants = cva('flex max-w-full items-center overflow-x-auto', {
  variants: {
    look: {
      underline: 'gap-5 border-b border-line',
      pill: 'w-fit gap-0.5 rounded-full border border-line-strong bg-surface-2 p-[3px]',
    },
  },
});

export function TabsList({ className, ...props }: ComponentProps<typeof TabsPrimitive.List>) {
  const look = useContext(TabsLookContext);
  return <TabsPrimitive.List className={cn(listVariants({ look }), className)} {...props} />;
}

const triggerVariants = cva(
  'inline-flex shrink-0 items-center gap-2 text-md font-medium whitespace-nowrap text-ink-3 ' +
    'transition-[color,background-color,box-shadow] duration-(--dur-1) ease-soft ' +
    'hover:text-ink disabled:pointer-events-none disabled:opacity-50 data-[state=active]:text-ink [&_svg]:size-4',
  {
    variants: {
      look: {
        underline: '-mb-px h-10 border-b-2 border-transparent data-[state=active]:border-action',
        pill: 'h-7 rounded-full px-3 data-[state=active]:bg-surface data-[state=active]:shadow-1',
      },
    },
  },
);

export interface TabsTriggerProps
  extends ComponentProps<typeof TabsPrimitive.Trigger>, VariantProps<typeof triggerVariants> {}

export function TabsTrigger({ className, ...props }: TabsTriggerProps) {
  const look = useContext(TabsLookContext);
  return <TabsPrimitive.Trigger className={cn(triggerVariants({ look }), className)} {...props} />;
}

export function TabsContent({ className, ...props }: ComponentProps<typeof TabsPrimitive.Content>) {
  return (
    <TabsPrimitive.Content
      className={cn('min-w-0 data-[state=active]:animate-fade-in', className)}
      {...props}
    />
  );
}
