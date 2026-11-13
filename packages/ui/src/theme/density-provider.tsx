import {
  createContext,
  useCallback,
  useContext,
  useLayoutEffect,
  useMemo,
  type ReactNode,
} from 'react';
import { useStoredState } from '../lib/use-stored-state.ts';

export const DENSITIES = ['comfortable', 'compact'] as const;
export type Density = (typeof DENSITIES)[number];

/** Mesma chave lida pelo script anti-flash (`apps/web/public/theme-init.js`). */
export const DENSITY_STORAGE_KEY = 'cupula.density';

interface DensityContextValue {
  density: Density;
  setDensity: (density: Density) => void;
  toggleDensity: () => void;
}

const DensityContext = createContext<DensityContextValue | null>(null);

export function DensityProvider({ children }: { children: ReactNode }) {
  const [density, setDensity] = useStoredState<Density>(
    DENSITY_STORAGE_KEY,
    DENSITIES,
    'comfortable',
  );

  useLayoutEffect(() => {
    document.documentElement.setAttribute('data-density', density);
  }, [density]);

  const toggleDensity = useCallback(() => {
    setDensity(density === 'compact' ? 'comfortable' : 'compact');
  }, [density, setDensity]);

  const value = useMemo(
    () => ({ density, setDensity, toggleDensity }),
    [density, setDensity, toggleDensity],
  );
  return <DensityContext value={value}>{children}</DensityContext>;
}

export function useDensity(): DensityContextValue {
  const context = useContext(DensityContext);
  if (!context) throw new Error('useDensity precisa estar dentro de <DensityProvider>.');
  return context;
}
