import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { AreaAtmosphere, PageHeader } from '@cupula/ui';
import { Wallet } from 'lucide-react';
import { Suspense } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadingRows } from '../query-state.tsx';

/*
 * Casca da área de Finanças (contrato da fase 5, seção 7.1).
 *
 * Uma área, sete abas: **Visão geral** (saldos, patrimônio, mês e vencimentos), **Lançamentos**
 * (lista, filtros e lançamento rápido), **Contas** (contas, cartões e categorias), **Orçamento**,
 * **Recorrências** (com Assinaturas), **Relatórios** e **Importar**. O `data-area="finance"`
 * veste a página com o sálvia da área (tokens do design system) e o `Outlet` é lazy pelo
 * `router.tsx` — a Tela Inicial não baixa nada daqui até alguém abrir `/financas`.
 */

const AREA_TABS = [
  { to: '/financas', labelKey: 'finance.area.overview', end: true },
  { to: '/financas/lancamentos', labelKey: 'finance.area.transactions', end: false },
  { to: '/financas/contas', labelKey: 'finance.area.accounts', end: false },
  { to: '/financas/orcamento', labelKey: 'finance.area.budget', end: false },
  { to: '/financas/recorrencias', labelKey: 'finance.area.recurrences', end: false },
  { to: '/financas/relatorios', labelKey: 'finance.area.reports', end: false },
  { to: '/financas/importar', labelKey: 'finance.area.import', end: false },
] as const satisfies readonly { to: string; labelKey: MessageKey; end: boolean }[];

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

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

      <nav aria-label={t('finance.area.tabsLabel')} className="mb-6 border-b border-line">
        <ul className="scroll-area -mx-4 flex gap-5 overflow-x-auto px-4 sm:-mx-page sm:px-page">
          {AREA_TABS.map((tab) => (
            <li key={tab.to}>
              <NavLink to={tab.to} end={tab.end} className={tabClass}>
                {t(tab.labelKey)}
              </NavLink>
            </li>
          ))}
        </ul>
      </nav>

      <Suspense fallback={<LoadingRows label={t('finance.area.loading')} rows={3} />}>
        <Outlet />
      </Suspense>
    </div>
  );
}
