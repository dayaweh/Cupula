import { cva, type VariantProps } from 'class-variance-authority';
import { Monitor, Moon, Sun } from 'lucide-react';
import { ToggleGroup } from 'radix-ui';
import { cn } from '../lib/cn.ts';
import { THEME_CHOICES, useTheme, type ThemeChoice } from './theme-provider.tsx';

const groupVariants = cva(
  'relative inline-grid shrink-0 grid-cols-3 rounded-full border border-line-strong bg-surface-2 p-[3px]',
  {
    variants: { size: { sm: '[--seg:1.75rem]', md: '[--seg:2rem]' } },
    defaultVariants: { size: 'md' },
  },
);

// O cursor desliza com mola até a opção ativa.
const thumbVariants = cva(
  'pointer-events-none absolute top-[3px] left-[3px] h-[calc(100%-6px)] w-(--seg) rounded-full border border-line-strong bg-surface shadow-1 ' +
    'transition-[translate] duration-(--dur-spring) ease-spring',
  {
    variants: {
      choice: {
        light: 'translate-x-0',
        system: 'translate-x-(--seg)',
        dark: 'translate-x-[calc(var(--seg)*2)]',
      },
    },
  },
);

const icons = { light: Sun, system: Monitor, dark: Moon } as const;
const order = ['light', 'system', 'dark'] as const;

export interface ThemeToggleProps extends VariantProps<typeof groupVariants> {
  labels: { group: string; light: string; system: string; dark: string };
  /** Avisado quando a pessoa escolhe um tema (além da troca local, que já acontece). */
  onChoiceChange?: ((choice: ThemeChoice) => void) | undefined;
  className?: string;
}

function isThemeChoice(value: string): value is ThemeChoice {
  return THEME_CHOICES.some((choice) => choice === value);
}

/** Alternador de tema: claro, seguir o sistema, escuro. */
export function ThemeToggle({ labels, size, className, onChoiceChange }: ThemeToggleProps) {
  const { choice, setChoice } = useTheme();
  return (
    <ToggleGroup.Root
      type="single"
      value={choice}
      aria-label={labels.group}
      onValueChange={(value) => {
        // Clicar na opção ativa devolve '': o tema nunca fica sem escolha.
        if (!isThemeChoice(value)) return;
        setChoice(value);
        onChoiceChange?.(value);
      }}
      className={cn(groupVariants({ size }), className)}
    >
      <span aria-hidden="true" className={thumbVariants({ choice })} />
      {order.map((option) => {
        const Icon = icons[option];
        return (
          <ToggleGroup.Item
            key={option}
            value={option}
            aria-label={labels[option]}
            title={labels[option]}
            className="relative grid aspect-[8/7] w-(--seg) place-items-center rounded-full text-ink-3 transition-colors duration-(--dur-1) ease-soft hover:text-ink data-[state=on]:text-ink"
          >
            <Icon aria-hidden="true" className="size-4" />
          </ToggleGroup.Item>
        );
      })}
    </ToggleGroup.Root>
  );
}
