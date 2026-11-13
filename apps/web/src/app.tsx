import { I18nProvider, useT } from '@cupula/i18n/react';
import { DensityProvider, ThemeProvider, ToastProvider, TooltipProvider } from '@cupula/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useState, type ReactNode } from 'react';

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
export function AppProviders({ children }: { children: ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          // App local: o servidor está na mesma máquina, não há por que insistir muito.
          queries: { staleTime: 30_000, retry: 1, refetchOnWindowFocus: false },
        },
      }),
  );
  return (
    <I18nProvider>
      <ThemeProvider>
        <DensityProvider>
          <QueryClientProvider client={queryClient}>
            <UiProviders>{children}</UiProviders>
          </QueryClientProvider>
        </DensityProvider>
      </ThemeProvider>
    </I18nProvider>
  );
}
