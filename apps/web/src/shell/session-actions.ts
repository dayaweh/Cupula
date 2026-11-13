import { useT } from '@cupula/i18n/react';
import { useCallback } from 'react';
import { useErrorToast } from '../api/feedback.ts';
import { useSession } from '../session/session.tsx';

/** "Bloquear agora" e "Sair", iguais no menu do cabeçalho e na paleta de comandos. */
export function useSessionActions() {
  const t = useT();
  const { lock, logout } = useSession();
  const notifyError = useErrorToast();

  const lockNow = useCallback(() => {
    lock().catch((error: unknown) => {
      notifyError(error, t('auth.lockFailed'));
    });
  }, [lock, notifyError, t]);

  const signOut = useCallback(() => {
    logout().catch((error: unknown) => {
      notifyError(error, t('auth.signOutFailed'));
    });
  }, [logout, notifyError, t]);

  return { lockNow, signOut };
}
