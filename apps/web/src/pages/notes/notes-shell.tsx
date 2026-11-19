import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AreaAtmosphere,
  AreaSeal,
  Button,
  Dialog,
  DialogClose,
  DialogTrigger,
  DrawerContent,
  IconButton,
  Separator,
} from '@cupula/ui';
import { House, LayoutTemplate, NotebookPen, PanelLeft, Trash2, Waypoints, X } from 'lucide-react';
import { useState, type ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { PageTree } from './page-tree.tsx';

/*
 * Casca de Anotações (contrato da fase 1, seções 7.1, 7.2 e 7.6).
 *
 * No computador a árvore fica numa coluna fixa à esquerda; no celular ela vira gaveta, aberta
 * por um botão acima do conteúdo. A lavagem creme-âmbar da área entra por `AreaAtmosphere`, com
 * os tokens `--area-notes-*` que já existem — nenhuma cor nova.
 */

interface NotesNavItem {
  readonly to: string;
  readonly labelKey: MessageKey;
  readonly icon: typeof House;
  /** Visão geral só fica "atual" no endereço exato; as demais, também nas subrotas. */
  readonly end: boolean;
}

const NOTES_NAV = [
  { to: '/anotacoes', labelKey: 'notes.nav.overview', icon: House, end: true },
  { to: '/anotacoes/lixeira', labelKey: 'notes.nav.trash', icon: Trash2, end: false },
  { to: '/anotacoes/modelos', labelKey: 'notes.nav.templates', icon: LayoutTemplate, end: false },
  { to: '/anotacoes/grafo', labelKey: 'notes.nav.graph', icon: Waypoints, end: false },
] as const satisfies readonly NotesNavItem[];

const navItemClass =
  'flex min-h-9 items-center gap-2.5 rounded-md border border-transparent px-2 text-md font-medium text-ink-2 ' +
  'transition-[background-color,color,border-color,box-shadow] duration-(--dur-1) ease-soft hover:bg-surface-3 hover:text-ink ' +
  'aria-[current=page]:border-line aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-card ' +
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3';

function NotesSidebar({ onNavigate }: { onNavigate?: (() => void) | undefined }) {
  const t = useT();
  return (
    <div className="flex min-h-0 flex-col gap-3 max-lg:[&_a]:min-h-12 max-lg:[&_button]:min-h-12 max-lg:[&_button]:min-w-12 max-lg:[&_input]:h-12 max-lg:[&_li]:min-h-12">
      <Link
        to="/anotacoes"
        onClick={onNavigate}
        className="flex items-center gap-2.5 rounded-md px-1 py-1"
      >
        <AreaSeal area="notes" size="md">
          <NotebookPen aria-hidden="true" />
        </AreaSeal>
        <span className="min-w-0 truncate font-display text-lg font-medium text-ink">
          {t('nav.areas.notes')}
        </span>
      </Link>

      <nav aria-label={t('notes.shell.nav')}>
        <ul className="grid gap-0.5">
          {NOTES_NAV.map((item) => {
            const Icon = item.icon;
            return (
              <li key={item.to}>
                <NavLink to={item.to} end={item.end} onClick={onNavigate} className={navItemClass}>
                  <Icon aria-hidden="true" />
                  <span className="min-w-0 truncate">{t(item.labelKey)}</span>
                </NavLink>
              </li>
            );
          })}
        </ul>
      </nav>

      <Separator />

      <PageTree onNavigate={onNavigate} />
    </div>
  );
}

/**
 * Casca da área de Anotações: árvore fixa no desktop e gaveta no celular.
 *
 * `showTree={false}` é a nota de cúpula (fase 6, 7.5): a árvore pessoal não lista nota de
 * projeto, então o editor abre sem a coluna nem a gaveta.
 */
export function NotesShell({
  children,
  showTree = true,
}: {
  children: ReactNode;
  showTree?: boolean;
}) {
  const t = useT();
  const [drawerOpen, setDrawerOpen] = useState(false);

  return (
    <div className="relative isolate">
      <AreaAtmosphere area="notes" intensity="whisper" reach="short" />
      {showTree ? (
        <div className="grid grid-cols-1 gap-x-10 gap-y-5 lg:grid-cols-[15rem_minmax(0,1fr)] xl:grid-cols-[17rem_minmax(0,1fr)]">
          <aside className="hidden min-w-0 lg:block">
            <div className="scroll-area sticky top-[calc(var(--header-height)+1.5rem)] max-h-[calc(100dvh-var(--header-height)-3rem)] overflow-y-auto pr-1">
              <NotesSidebar />
            </div>
          </aside>

          <div className="min-w-0">
            <div className="mb-4 lg:hidden">
              <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
                <DialogTrigger asChild>
                  <Button
                    variant="secondary"
                    size="sm"
                    className="max-lg:min-h-12"
                    iconStart={<PanelLeft aria-hidden="true" />}
                  >
                    {t('notes.shell.openTree')}
                  </Button>
                </DialogTrigger>
                <DrawerContent title={t('notes.shell.drawerTitle')} size="lg">
                  <div className="flex items-center justify-between gap-2 px-4 pt-4">
                    <p className="font-display text-lg font-medium text-ink">
                      {t('notes.shell.drawerTitle')}
                    </p>
                    <DialogClose asChild>
                      <IconButton label={t('common.close')} size="sm" className="max-lg:size-12">
                        <X aria-hidden="true" />
                      </IconButton>
                    </DialogClose>
                  </div>
                  <div className="scroll-area min-h-0 flex-1 overflow-y-auto p-4 pt-2">
                    <NotesSidebar
                      onNavigate={() => {
                        setDrawerOpen(false);
                      }}
                    />
                  </div>
                </DrawerContent>
              </Dialog>
            </div>

            {children}
          </div>
        </div>
      ) : (
        <div className="min-w-0">{children}</div>
      )}
    </div>
  );
}
