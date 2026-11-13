import type { Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useCallback } from 'react';
import { isApiError } from './client.ts';

/** Explicação curta de uma falha, para toast ou estado de erro. */
export function describeError(error: unknown, t: Translate): string {
  if (!isApiError(error)) return t('errors.generic');
  if (error.code === 'network_error') return t('errors.network');
  if (error.code === 'invalid_response' || error.code === 'internal_error') {
    return t('errors.generic');
  }
  // As mensagens de domínio do servidor já são escritas em português para quem usa.
  return error.message;
}

/**
 * Avisa uma falha de alteração por toast. `401` e `423` ficam de fora: o portão de sessão
 * já troca a tela para Entrar ou Desbloquear.
 */
export function useErrorToast(): (error: unknown, title: string) => void {
  const { toast } = useToast();
  const t = useT();
  return useCallback(
    (error, title) => {
      if (isApiError(error) && (error.status === 401 || error.status === 423)) return;
      toast({ tone: 'danger', title, description: describeError(error, t) });
    },
    [toast, t],
  );
}
