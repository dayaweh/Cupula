import { cva, type VariantProps } from 'class-variance-authority';
import { Command } from 'cmdk';
import { Search } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useRef, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { ScrollLock } from '../lib/scroll-lock.tsx';
import { Kbd } from './display.tsx';

export interface CommandPaletteItem {
  /** Identificador estável e único na paleta. */
  id: string;
  label: string;
  icon?: ReactNode;
  /** Termos extras que também encontram o item. */
  keywords?: readonly string[];
  /** Dica à direita (ex.: estado atual). */
  hint?: string;
  onSelect: () => void;
}

export interface CommandPaletteGroup {
  id: string;
  heading: string;
  items: readonly CommandPaletteItem[];
}

const paletteVariants = cva(
  'relative mt-[12vh] flex max-h-[min(70vh,32rem)] w-full flex-col overflow-hidden rounded-xl border border-line-strong bg-surface text-ink shadow-3 ' +
    'group-data-[state=closed]/layer:animate-pop-out group-data-[state=open]/layer:animate-pop-in',
  {
    variants: { size: { md: 'max-w-xl', lg: 'max-w-2xl' } },
    defaultVariants: { size: 'md' },
  },
);

export interface CommandPaletteProps extends VariantProps<typeof paletteVariants> {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  groups: readonly CommandPaletteGroup[];
  /** Título para leitores de tela. */
  label: string;
  placeholder: string;
  emptyText: string;
  /** Rótulo da tecla que fecha, mostrado ao lado da busca (ex.: "Esc"). */
  closeKeyLabel: string;
  className?: string;
}

/**
 * Paleta de comandos. Abre e fecha com Ctrl+K (ou Cmd+K), navega por setas,
 * Enter escolhe, Esc fecha. Sem `Command.Dialog` do cmdk: ele monta o
 * Overlay do Radix, que injeta <style> (ver overlays.tsx).
 */
export function CommandPalette({
  open,
  onOpenChange,
  groups,
  label,
  placeholder,
  emptyText,
  closeKeyLabel,
  size,
  className,
}: CommandPaletteProps) {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== 'k' || !(event.ctrlKey || event.metaKey)) return;
      if (event.altKey || event.shiftKey) return;
      event.preventDefault();
      onOpenChange(!open);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open, onOpenChange]);

  // Sem gatilho fixo (abre por atalho), o Radix não sabe para onde devolver o
  // foco: guardamos quem tinha o foco ao abrir e devolvemos ao fechar.
  const returnFocus = useRef<Element | null>(null);

  return (
    <DialogPrimitive.Root open={open} onOpenChange={onOpenChange}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onOpenAutoFocus={() => {
            returnFocus.current = document.activeElement;
          }}
          onCloseAutoFocus={() => {
            const target = returnFocus.current;
            if (target instanceof HTMLElement && target.isConnected) target.focus();
          }}
          className="group/layer fixed inset-0 z-50 flex items-start justify-center overflow-y-auto p-4 outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in"
        >
          <ScrollLock />
          <DialogPrimitive.Close asChild>
            <div aria-hidden="true" className="fixed inset-0 bg-veil" />
          </DialogPrimitive.Close>
          <DialogPrimitive.Title className="sr-only">{label}</DialogPrimitive.Title>
          <Command label={label} loop className={cn(paletteVariants({ size }), className)}>
            <div className="flex items-center gap-3 border-b border-line px-4">
              <Search aria-hidden="true" className="size-5 shrink-0 text-ink-3" />
              <Command.Input
                placeholder={placeholder}
                className="h-14 min-w-0 flex-1 bg-transparent text-lg text-ink outline-none placeholder:text-ink-3"
              />
              <Kbd>{closeKeyLabel}</Kbd>
            </div>
            <Command.List className="scroll-area min-h-0 flex-1 overflow-y-auto p-2">
              <Command.Empty className="px-3 py-10 text-center text-md text-ink-3">
                {emptyText}
              </Command.Empty>
              {groups.map((group) => (
                <Command.Group
                  key={group.id}
                  heading={group.heading}
                  className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3"
                >
                  {group.items.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={item.id}
                      keywords={[item.label, ...(item.keywords ?? [])]}
                      onSelect={() => {
                        onOpenChange(false);
                        item.onSelect();
                      }}
                      className="flex min-h-10 cursor-default items-center gap-3 rounded-md px-3 text-md text-ink-2 select-none data-[selected=true]:bg-surface-3 data-[selected=true]:text-ink [&_svg]:size-4 [&_svg]:shrink-0"
                    >
                      {item.icon}
                      <span className="min-w-0 flex-1 truncate">{item.label}</span>
                      {item.hint ? <span className="text-xs text-ink-3">{item.hint}</span> : null}
                    </Command.Item>
                  ))}
                </Command.Group>
              ))}
            </Command.List>
          </Command>
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}
