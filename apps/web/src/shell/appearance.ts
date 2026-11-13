import type { SettingsPatch } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useDensity, useTheme, type Density, type ThemeChoice } from '@cupula/ui';
import { useCallback } from 'react';
import { useErrorToast } from '../api/feedback.ts';
import { usePatchSettings } from '../api/hooks.ts';

/**
 * Tema e densidade: a troca vale na hora neste navegador (e fica na preferência local, que
 * evita o flash ao abrir) e é salva no servidor, que é quem vale entre navegadores.
 */
export function useAppearance() {
  const t = useT();
  const { choice, setChoice } = useTheme();
  const { density, setDensity } = useDensity();
  const { mutate } = usePatchSettings();
  const notifyError = useErrorToast();

  const save = useCallback(
    (patch: SettingsPatch) => {
      mutate(patch, {
        onError: (error) => {
          notifyError(error, t('errors.saveFailed'));
        },
      });
    },
    [mutate, notifyError, t],
  );

  /** Só salva no servidor: para quem já trocou o tema local (o alternador do cabeçalho). */
  const persistTheme = useCallback(
    (theme: ThemeChoice) => {
      save({ theme });
    },
    [save],
  );
  const changeTheme = useCallback(
    (theme: ThemeChoice) => {
      setChoice(theme);
      save({ theme });
    },
    [setChoice, save],
  );
  const changeDensity = useCallback(
    (next: Density) => {
      setDensity(next);
      save({ density: next });
    },
    [setDensity, save],
  );

  return { theme: choice, density, changeTheme, changeDensity, persistTheme };
}
