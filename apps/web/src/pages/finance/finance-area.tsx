import { useT } from '@cupula/i18n/react';
import { AreaAtmosphere, PageHeader } from '@cupula/ui';
import { Wallet } from 'lucide-react';
import { Outlet } from 'react-router';
import { useDocumentTitle } from '../../shell/document-title.ts';

/**
 * Casca da área `/financas` (esqueleto). A pista D2 completa com as abas da seção 7.1, no
 * padrão de `pages/goals/goals-area.tsx`.
 */
export function FinanceArea() {
  const t = useT();
  useDocumentTitle(t('nav.areas.finance'));

  return (
    <div data-area="finance" className="relative isolate">
      <AreaAtmosphere area="finance" intensity="whisper" reach="short" />
      <PageHeader
        title={t('nav.areas.finance')}
        description={t('areas.finance.description')}
        icon={<Wallet aria-hidden="true" />}
      />
      <Outlet />
    </div>
  );
}
