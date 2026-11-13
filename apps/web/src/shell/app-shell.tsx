import { useT } from '@cupula/i18n/react';
import {
  AreaAtmosphere,
  Dialog,
  DialogTrigger,
  DrawerContent,
  IconButton,
  Kbd,
  ThemeToggle,
  cn,
  useStoredState,
} from '@cupula/ui';
import { Menu, Search } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Outlet, ScrollRestoration, useLocation, useOutletContext } from 'react-router';
import { areaForPath } from '../areas.ts';
import { useAppearance } from './appearance.ts';
import { CommandMenu } from './command-menu.tsx';
import { NotificationsBell } from './notifications.tsx';
import { Sidebar } from './sidebar.tsx';
import { UserMenu } from './user-menu.tsx';

export const SIDEBAR_STORAGE_KEY = 'cupula.sidebar';
const SIDEBAR_STATES = ['open', 'collapsed'] as const;

/** O que a casca oferece às telas. */
export interface ShellContext {
  openPalette: () => void;
}

export function useShell(): ShellContext {
  return useOutletContext<ShellContext>();
}

/** Verdadeiro depois que a página rola: o cabeçalho ganha fundo e fio. */
function useScrolled(): boolean {
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const onScroll = () => {
      setScrolled(window.scrollY > 4);
    };
    onScroll();
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      window.removeEventListener('scroll', onScroll);
    };
  }, []);
  return scrolled;
}

/** A casca do app: barra lateral, cabeçalho, atmosfera da área e o conteúdo da rota. */
export function AppShell() {
  const t = useT();
  const { pathname } = useLocation();
  const area = areaForPath(pathname);
  // Uma "tela" é o primeiro trecho do endereço: as seções das Configurações trocam o
  // conteúdo sem refazer a entrada nem tirar o foco da navegação delas.
  const screen = pathname.split('/')[1] ?? '';
  const lastScreen = useRef(screen);
  useEffect(() => {
    if (lastScreen.current === screen) return;
    lastScreen.current = screen;
    // Ao trocar de tela, o foco vai para o conteúdo novo (quem usa teclado ou leitor de
    // tela continua dali, e não do link em que clicou).
    document.getElementById('conteudo')?.focus({ preventScroll: true });
  }, [screen]);
  const [sidebar, setSidebar] = useStoredState(SIDEBAR_STORAGE_KEY, SIDEBAR_STATES, 'open');
  const collapsed = sidebar === 'collapsed';
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const scrolled = useScrolled();
  const { persistTheme } = useAppearance();
  const shellContext = useMemo<ShellContext>(
    () => ({
      openPalette: () => {
        setPaletteOpen(true);
      },
    }),
    [],
  );

  return (
    <div
      className={cn(
        'grid min-h-dvh grid-cols-1 transition-[grid-template-columns] duration-(--dur-3) ease-soft',
        collapsed
          ? 'md:grid-cols-[var(--sidebar-collapsed)_minmax(0,1fr)]'
          : 'md:grid-cols-[var(--sidebar-open)_minmax(0,1fr)]',
      )}
    >
      <a
        href="#conteudo"
        className="fixed top-3 left-3 z-[70] -translate-y-[200%] rounded-md bg-action px-4 py-2 font-medium text-on-action shadow-2 transition-[translate] duration-(--dur-2) ease-soft focus-visible:translate-y-0"
      >
        {t('nav.skipToContent')}
      </a>

      <aside
        id="barra-lateral"
        className="sticky top-0 z-30 hidden h-dvh overflow-hidden border-r border-line md:block"
      >
        <Sidebar
          collapsed={collapsed}
          onToggleCollapsed={() => {
            setSidebar(collapsed ? 'open' : 'collapsed');
          }}
        />
      </aside>

      <div data-area={area} className="relative isolate flex min-w-0 flex-col">
        <AreaAtmosphere area={area} />

        <header
          className={cn(
            'sticky top-0 z-20 flex h-header items-center gap-3 border-b px-4 transition-[background-color,border-color] duration-(--dur-2) ease-soft sm:px-page',
            scrolled ? 'border-line bg-paper/85 backdrop-blur-md' : 'border-transparent',
          )}
        >
          {/* O gatilho fica dentro do Dialog: é para ele que o foco volta ao fechar a gaveta. */}
          <Dialog open={drawerOpen} onOpenChange={setDrawerOpen}>
            <DialogTrigger asChild>
              <IconButton label={t('nav.openMenu')} className="md:hidden">
                <Menu aria-hidden="true" />
              </IconButton>
            </DialogTrigger>
            <DrawerContent title={t('nav.menuTitle')}>
              <Sidebar
                onClose={() => {
                  setDrawerOpen(false);
                }}
                onNavigate={() => {
                  setDrawerOpen(false);
                }}
              />
            </DrawerContent>
          </Dialog>

          <button
            type="button"
            aria-haspopup="dialog"
            aria-keyshortcuts="Control+K Meta+K"
            onClick={() => {
              setPaletteOpen(true);
            }}
            className="flex h-control-md min-w-0 flex-1 items-center gap-2.5 rounded-md border border-line-strong bg-surface pr-2 pl-3 text-left text-md text-ink-3 shadow-relief transition-[border-color,box-shadow] duration-(--dur-1) ease-soft hover:border-control hover:shadow-card sm:max-w-xs"
          >
            <Search aria-hidden="true" className="size-4 shrink-0" />
            <span className="min-w-0 flex-1 truncate">{t('nav.search')}</span>
            <Kbd className="max-sm:hidden">{t('nav.searchShortcut')}</Kbd>
          </button>

          <div className="ml-auto flex items-center gap-1 sm:gap-2">
            <NotificationsBell />
            <UserMenu />
            <ThemeToggle
              size="sm"
              className="ml-1 max-sm:hidden"
              onChoiceChange={persistTheme}
              labels={{
                group: t('theme.label'),
                light: t('theme.light'),
                system: t('theme.system'),
                dark: t('theme.dark'),
              }}
            />
          </div>
        </header>

        <main id="conteudo" tabIndex={-1} className="min-w-0 flex-1 outline-none">
          {/* A chave refaz a entrada a cada rota: transição curta entre telas. */}
          <div
            key={screen}
            className="mx-auto w-full max-w-6xl animate-rise-in px-4 pt-6 pb-20 sm:px-page sm:pt-10"
          >
            <Outlet context={shellContext} />
          </div>
        </main>
      </div>

      <CommandMenu open={paletteOpen} onOpenChange={setPaletteOpen} />
      <ScrollRestoration />
    </div>
  );
}
