import { cva, type VariantProps } from 'class-variance-authority';
import { Command, defaultFilter } from 'cmdk';
import { Search } from 'lucide-react';
import { Dialog as DialogPrimitive } from 'radix-ui';
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { ScrollLock } from '../lib/scroll-lock.tsx';
import { Kbd } from './display.tsx';
import { Spinner } from './feedback.tsx';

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
  /** Texto digitado, quando quem usa precisa dele (ex.: busca no servidor). */
  query?: string | undefined;
  onQueryChange?: ((query: string) => void) | undefined;
  /** Mostra um indicador de atividade no lugar da lupa. */
  busy?: boolean | undefined;
  className?: string;
}

const MIN_FUZZY_SCORE = 0.05;

/** Minúsculas e sem acentos: "configuracoes" encontra "Configurações". */
function normalize(text: string): string {
  return text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
}

/**
 * Nota de um item para o texto digitado (0 = fica de fora). Rótulo ou palavra-chave igual ao
 * texto vem primeiro, depois o que começa com ele, depois palavra que começa com ele, e só
 * então a busca aproximada do cmdk.
 */
function scoreItem(item: CommandPaletteItem, search: string): number {
  const wanted = normalize(search);
  if (wanted.length === 0) return 1;
  const terms = [item.label, ...(item.keywords ?? [])].map(normalize);
  if (terms.some((term) => term === wanted)) return 1;
  if (terms.some((term) => term.startsWith(wanted))) return 0.95;
  if (terms.some((term) => term.split(/[\s:,.-]+/).some((word) => word.startsWith(wanted)))) {
    return 0.9;
  }
  const fuzzy = defaultFilter(normalize(item.id), wanted, terms);
  // Abaixo disso a semelhança é acaso ("seguro" achava "Sair"): melhor ficar de fora.
  return fuzzy < MIN_FUZZY_SCORE ? 0 : fuzzy * 0.8;
}

/**
 * Filtra e ordena aqui, e não no cmdk: a ordenação de grupos do cmdk 1.1 procura cada grupo
 * por um id interno que não bate com o atributo do elemento, então os grupos nunca trocavam
 * de lugar e "sair" escolhia "Tema: seguir o sistema" (grupo de cima) antes de "Sair".
 */
function rankGroups(groups: readonly CommandPaletteGroup[], search: string): CommandPaletteGroup[] {
  if (normalize(search).length === 0) return [...groups];
  return groups
    .map((group) => {
      const scored = group.items
        .map((item) => ({ item, score: scoreItem(item, search) }))
        .filter((entry) => entry.score > 0)
        .sort((a, b) => b.score - a.score);
      return { group, scored, best: scored[0]?.score ?? 0 };
    })
    .filter((entry) => entry.scored.length > 0)
    .sort((a, b) => b.best - a.best)
    .map(({ group, scored }) => ({ ...group, items: scored.map((entry) => entry.item) }));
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
  query,
  onQueryChange,
  busy = false,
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

  // O texto pode ser controlado por quem usa (busca no servidor) ou ficar aqui dentro.
  const [ownQuery, setOwnQuery] = useState('');
  const search = query ?? ownQuery;
  const changeQuery = (next: string) => {
    setOwnQuery(next);
    onQueryChange?.(next);
  };
  const handleOpenChange = (next: boolean) => {
    if (!next) setOwnQuery('');
    onOpenChange(next);
  };
  const visible = useMemo(() => rankGroups(groups, search), [groups, search]);

  // O item em destaque é sempre o primeiro da lista quando ela muda de cara (inclusive
  // quando os resultados do servidor chegam depois da digitação), para Enter escolher o
  // que aparece no topo.
  const firstId = visible[0]?.items[0]?.id ?? '';
  const [selected, setSelected] = useState(firstId);
  const [lastFirstId, setLastFirstId] = useState(firstId);
  if (firstId !== lastFirstId) {
    setLastFirstId(firstId);
    setSelected(firstId);
  }

  return (
    <DialogPrimitive.Root open={open} onOpenChange={handleOpenChange}>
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
          <Command
            label={label}
            loop
            shouldFilter={false}
            value={selected}
            onValueChange={setSelected}
            className={cn(paletteVariants({ size }), className)}
          >
            <div className="flex items-center gap-3 border-b border-line px-4">
              {busy ? (
                <Spinner tone="muted" />
              ) : (
                <Search aria-hidden="true" className="size-5 shrink-0 text-ink-3" />
              )}
              <Command.Input
                value={search}
                onValueChange={changeQuery}
                placeholder={placeholder}
                className="h-14 min-w-0 flex-1 bg-transparent text-lg text-ink outline-none placeholder:text-ink-3"
              />
              <Kbd>{closeKeyLabel}</Kbd>
            </div>
            <Command.List className="scroll-area min-h-0 flex-1 overflow-y-auto p-2">
              <Command.Empty className="px-3 py-10 text-center text-md text-ink-3">
                {emptyText}
              </Command.Empty>
              {visible.map((group) => (
                <Command.Group
                  key={group.id}
                  value={group.id}
                  heading={group.heading}
                  className="[&_[cmdk-group-heading]]:px-3 [&_[cmdk-group-heading]]:pt-3 [&_[cmdk-group-heading]]:pb-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-ink-3"
                >
                  {group.items.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={item.id}
                      onSelect={() => {
                        handleOpenChange(false);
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
