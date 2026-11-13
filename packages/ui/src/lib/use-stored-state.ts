import { useCallback, useEffect, useState } from 'react';
import { readStored, writeStored } from './storage.ts';

/**
 * Estado salvo no localStorage, restrito a um conjunto fechado de valores.
 * Também acompanha mudanças feitas em outra aba.
 */
export function useStoredState<T extends string>(
  key: string,
  allowed: readonly T[],
  fallback: T,
): [T, (next: T) => void] {
  const parse = useCallback(
    (raw: string | null): T => allowed.find((item) => item === raw) ?? fallback,
    [allowed, fallback],
  );
  const [value, setValue] = useState<T>(() => parse(readStored(key)));

  useEffect(() => {
    const onStorage = (event: StorageEvent) => {
      if (event.key === key) setValue(parse(event.newValue));
    };
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener('storage', onStorage);
    };
  }, [key, parse]);

  const update = useCallback(
    (next: T) => {
      setValue(next);
      writeStored(key, next);
    },
    [key],
  );

  return [value, update];
}
