import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
  type ReactNode,
} from 'react';
import { useStoredState } from '../lib/use-stored-state.ts';

export const THEME_CHOICES = ['light', 'dark', 'system'] as const;
export type ThemeChoice = (typeof THEME_CHOICES)[number];
export type ResolvedTheme = 'light' | 'dark';

/** Mesma chave lida pelo script anti-flash (`apps/web/public/theme-init.js`). */
export const THEME_STORAGE_KEY = 'cupula.theme';

const DARK_QUERY = '(prefers-color-scheme: dark)';
const TRANSITION_MS = 450;

interface ThemeContextValue {
  /** Preferência da pessoa. */
  choice: ThemeChoice;
  /** Tema efetivamente aplicado. */
  resolved: ResolvedTheme;
  setChoice: (choice: ThemeChoice) => void;
}

const ThemeContext = createContext<ThemeContextValue | null>(null);

function subscribeSystem(onChange: () => void): () => void {
  if (typeof window.matchMedia !== 'function') return () => undefined;
  const query = window.matchMedia(DARK_QUERY);
  query.addEventListener('change', onChange);
  return () => {
    query.removeEventListener('change', onChange);
  };
}

function systemPrefersDark(): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(DARK_QUERY).matches;
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [choice, setStoredChoice] = useStoredState<ThemeChoice>(
    THEME_STORAGE_KEY,
    THEME_CHOICES,
    'system',
  );
  const systemDark = useSyncExternalStore(subscribeSystem, systemPrefersDark, () => false);
  const resolved: ResolvedTheme = choice === 'system' ? (systemDark ? 'dark' : 'light') : choice;
  const timer = useRef<number | undefined>(undefined);
  const first = useRef(true);

  useLayoutEffect(() => {
    const root = document.documentElement;
    // Na primeira pintura o script anti-flash já deixou o atributo certo:
    // a transição só entra em trocas feitas depois disso.
    if (!first.current && root.getAttribute('data-theme') !== resolved) {
      root.setAttribute('data-theme-transition', '');
      window.clearTimeout(timer.current);
      timer.current = window.setTimeout(() => {
        root.removeAttribute('data-theme-transition');
      }, TRANSITION_MS);
    }
    first.current = false;
    root.setAttribute('data-theme', resolved);
  }, [resolved]);

  useLayoutEffect(
    () => () => {
      window.clearTimeout(timer.current);
    },
    [],
  );

  const setChoice = useCallback(
    (next: ThemeChoice) => {
      setStoredChoice(next);
    },
    [setStoredChoice],
  );

  const value = useMemo(() => ({ choice, resolved, setChoice }), [choice, resolved, setChoice]);
  return <ThemeContext value={value}>{children}</ThemeContext>;
}

export function useTheme(): ThemeContextValue {
  const context = useContext(ThemeContext);
  if (!context) throw new Error('useTheme precisa estar dentro de <ThemeProvider>.');
  return context;
}
