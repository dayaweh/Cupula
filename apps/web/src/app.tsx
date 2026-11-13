import { I18nProvider, useT } from '@cupula/i18n/react';
import { DensityProvider, ThemeProvider, ToastProvider, TooltipProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { Status } from '@cupula/contracts';
import { useState, type ReactNode } from 'react';
import { isApiError } from './api/client.ts';
import { SessionProvider } from './session/session.tsx';

function UiProviders({ children }: { children: ReactNode }) {
  const t = useT();
  return (
    <TooltipProvider delayDuration={350}>
      <ToastProvider regionLabel={t('common.notifications')} closeLabel={t('common.close')}>
        {children}
      </ToastProvider>
    </TooltipProvider>
  );
}

/** Tudo o que as telas precisam em volta: idioma, tema, densidade, dados e avisos. */
export interface AppProvidersProps {
  /** Estado de sessão já conhecido (testes): pula a consulta inicial ao servidor. */
  initialStatus?: Status | undefined;
  children: ReactNode;
}

/** Só falha de rede merece nova tentativa; resposta de erro do servidor é definitiva. */
function shouldRetry(failureCount: number, error: unknown): boolean {
  return failureCount < 1 && isApiError(error) && error.code === 'network_error';
}

export function AppProviders({ initialStatus, children }: AppProvidersProps) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // App local: o servidor está na mesma máquina, não há por que insistir muito.
          queries: {
            staleTime: 30_000,
            retry: shouldRetry,
            retryDelay: 400,
            refetchOnWindowFocus: false,
          },
        },
      }),
  );
  return (
    <I18nProvider>
      <ThemeProvider>
        <DensityProvider>
          <QueryClientProvider client={queryClient}>
            <UiProviders>
              <SessionProvider initialStatus={initialStatus}>{children}</SessionProvider>
            </UiProviders>
          </QueryClientProvider>
        </DensityProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}
