import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { AreaAtmosphere, PageHeader } from '@cupula/ui';
import { Sprout } from 'lucide-react';
import { Suspense } from 'react';
import { NavLink, Outlet } from 'react-router';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadingRows } from '../query-state.tsx';

/*
 * Casca da área de Metas e Hábitos (contrato da fase 4, seção 7.1).
 *
 * Uma área, quatro abas: **Hoje** (hábitos do dia e metas ativas), **Hábitos** (lista e
 * detalhe), **Metas** (lista e detalhe) e **Roda da Vida**. O `data-area="goals"` veste a
 * página com o pêssego da área (tokens do design system), e o `Outlet` é lazy pelo
 * `router.tsx` — a Tela Inicial não baixa nada daqui até alguém abrir `/metas`.
 */

const AREA_TABS = [
  { to: '/metas', labelKey: 'goals.area.today', end: true },
  { to: '/metas/habitos', labelKey: 'goals.area.habits', end: false },
  { to: '/metas/metas', labelKey: 'goals.area.goals', end: false },
  { to: '/metas/roda-da-vida', labelKey: 'goals.area.wheel', end: false },
] as const satisfies readonly { to: string; labelKey: MessageKey; end: boolean }[];

const tabClass =
  '-mb-px inline-flex h-10 items-center border-b-2 border-transparent text-md font-medium whitespace-nowrap text-ink-3 ' +
  'transition-[color,border-color] duration-(--dur-1) ease-soft hover:text-ink ' +
  'aria-[current=page]:border-action aria-[current=page]:text-ink max-sm:h-11';

export function GoalsArea() {
  const t = useT();
  useDocumentTitle(t('nav.areas.goals'));

  return (
    <div data-area="goals" className="relative isolate">
      <AreaAtmosphere area="goals" intensity="whisper" reach="short" />
      <PageHeader
        title={t('nav.areas.goals')}
        description={t('areas.goals.description')}
        icon={<Sprout aria-hidden="true" />}
      />

      <nav aria-label={t('goals.area.tabsLabel')} className="mb-6 border-b border-line">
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

      <Suspense fallback={<LoadingRows label={t('goals.area.loading')} rows={3} />}>
        <Outlet />
      </Suspense>
    </div>
  );
}
