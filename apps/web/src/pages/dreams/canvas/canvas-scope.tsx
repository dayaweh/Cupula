import type { Dream } from '@cupula/contracts';
import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

export interface CanvasCardScope {
  readonly selectedDream: Dream | null;
  readonly setSelectedDream: (dream: Dream | null) => void;
}

const CanvasCardScopeContext = createContext<CanvasCardScope | null>(null);

export function useCanvasCardScope(): CanvasCardScope | null {
  return useContext(CanvasCardScopeContext);
}

export function CanvasCardScopeProvider({ children }: { readonly children: ReactNode }) {
  const [selectedDream, setSelectedDream] = useState<Dream | null>(null);
  const value = useMemo(() => ({ selectedDream, setSelectedDream }), [selectedDream]);
  return (
    <CanvasCardScopeContext.Provider value={value}>{children}</CanvasCardScopeContext.Provider>
  );
}
