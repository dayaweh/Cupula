import type { Settings as SettingsData } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { PageHeader } from '@cupula/ui';
import {
  CalendarClock,
  Cloud,
  DatabaseBackup,
  FileOutput,
  Info,
  LayoutGrid,
  Palette,
  Settings,
  ShieldCheck,
  Tags,
  UserRoundCheck,
  type LucideIcon,
} from 'lucide-react';
import type { ReactNode } from 'react';
import { useEffect, useRef } from 'react';
import { Link, useParams } from 'react-router';
import { useSettings } from '../../api/hooks.ts';
import { SETTINGS_PATH } from '../../areas.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { NotFoundPage } from '../pages.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { PrivacySection, SystemSection } from './about.tsx';
import { LifeAreasSection } from './areas.tsx';
import { BackupSection, ExportSection } from './backup.tsx';
import { CalendarSettingsSection } from './calendar.tsx';
import { AppearanceSection, SecuritySection } from './general.tsx';
import { IntegrationsSection } from './integrations.tsx';
import { SettingsCard } from './parts.tsx';
import { TagsSection } from './tags.tsx';

interface SectionDefinition {
  /** Trecho do endereço: `/configuracoes/<slug>`. */
  slug: string;
  icon: LucideIcon;
  labelKey: MessageKey;
}

export const SETTINGS_SECTIONS = [
  { slug: 'aparencia', icon: Palette, labelKey: 'settings.sections.appearance' },
  { slug: 'calendario', icon: CalendarClock, labelKey: 'settings.sections.calendar' },
  { slug: 'integracoes', icon: Cloud, labelKey: 'settings.sections.integrations' },
  { slug: 'seguranca', icon: ShieldCheck, labelKey: 'settings.sections.security' },
  { slug: 'backup', icon: DatabaseBackup, labelKey: 'settings.sections.backup' },
  { slug: 'exportar', icon: FileOutput, labelKey: 'settings.sections.export' },
  { slug: 'areas', icon: LayoutGrid, labelKey: 'settings.sections.areas' },
  { slug: 'tags', icon: Tags, labelKey: 'settings.sections.tags' },
  { slug: 'privacidade', icon: UserRoundCheck, labelKey: 'settings.sections.privacy' },
  { slug: 'sistema', icon: Info, labelKey: 'settings.sections.system' },
] as const satisfies readonly SectionDefinition[];

type SectionSlug = (typeof SETTINGS_SECTIONS)[number]['slug'];

const linkClass =
  'flex min-h-9 shrink-0 items-center gap-2.5 rounded-md border border-transparent px-3 text-md font-medium whitespace-nowrap text-ink-2 ' +
  'transition-[background-color,color,border-color,box-shadow] duration-(--dur-1) ease-soft hover:bg-surface-3 hover:text-ink ' +
  'aria-[current=page]:border-line aria-[current=page]:bg-surface aria-[current=page]:text-ink aria-[current=page]:shadow-card ' +
  '[&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:text-ink-3';

/** Seções que dependem das preferências salvas: esperam `GET /settings`. */
function WithSettings({ children }: { children: (settings: SettingsData) => ReactNode }) {
  const t = useT();
  const settings = useSettings();
  if (settings.isPending) {
    return (
      <SettingsCard>
        <LoadingRows label={t('settings.loading')} rows={4} />
      </SettingsCard>
    );
  }
  if (settings.isError) {
    return (
      <LoadError
        title={t('errors.loadTitle')}
        error={settings.error}
        onRetry={() => {
          void settings.refetch();
        }}
      />
    );
  }
  return children(settings.data);
}

function SectionBody({ slug }: { slug: SectionSlug }) {
  switch (slug) {
    case 'aparencia':
      return <AppearanceSection />;
    case 'calendario':
      return (
        <WithSettings>{(settings) => <CalendarSettingsSection settings={settings} />}</WithSettings>
      );
    case 'integracoes':
      return <IntegrationsSection />;
    case 'seguranca':
      return <WithSettings>{(settings) => <SecuritySection settings={settings} />}</WithSettings>;
    case 'backup':
      return <WithSettings>{(settings) => <BackupSection settings={settings} />}</WithSettings>;
    case 'exportar':
      return <ExportSection />;
    case 'areas':
      return <LifeAreasSection />;
    case 'tags':
      return <TagsSection />;
    case 'privacidade':
      return <PrivacySection />;
    case 'sistema':
      return <SystemSection />;
  }
}

/** Configurações: navegação por seções à esquerda (no celular, em uma faixa rolável). */
export function SettingsPage() {
  const t = useT();
  const params = useParams();
  const current = SETTINGS_SECTIONS.find(
    (section) => section.slug === (params.section ?? SETTINGS_SECTIONS[0].slug),
  );
  const sectionTitle = current ? t(current.labelKey) : null;
  useDocumentTitle(sectionTitle ? `${sectionTitle} · ${t('nav.settings')}` : t('nav.settings'));
  const strip = useRef<HTMLUListElement>(null);

  /*
   * No celular a faixa rola na horizontal. Quando há mesmo o que rolar, a seção
   * atual é trazida para a vista; sem transbordo (no computador, ou com tudo
   * cabendo) nada se move. `block: 'nearest'` evita mexer na rolagem vertical.
   */
  useEffect(() => {
    const list = strip.current;
    if (list === null || list.scrollWidth <= list.clientWidth) return;
    const active = list.querySelector<HTMLElement>('[aria-current="page"]');
    // jsdom não implementa scrollIntoView; no navegador é o que centraliza a seção.
    if (active !== null && typeof active.scrollIntoView === 'function') {
      active.scrollIntoView({ block: 'nearest', inline: 'center' });
    }
  }, [current?.slug]);

  if (!current) return <NotFoundPage />;

  return (
    <>
      <PageHeader
        title={t('nav.settings')}
        description={t('settings.description')}
        icon={<Settings aria-hidden="true" />}
      />
      <div className="grid grid-cols-[minmax(0,1fr)] gap-x-10 gap-y-6 lg:grid-cols-[13rem_minmax(0,1fr)]">
        <nav
          aria-label={t('settings.sectionsNav')}
          className="min-w-0 lg:sticky lg:top-[calc(var(--header-height)+1.5rem)] lg:self-start"
        >
          <ul
            ref={strip}
            className="scroll-area scroll-fade-x -mx-4 flex gap-1 overflow-x-auto px-4 pb-1 sm:-mx-page sm:px-page lg:mx-0 lg:grid lg:gap-0.5 lg:overflow-visible lg:p-0"
          >
            {SETTINGS_SECTIONS.map((section) => {
              const Icon = section.icon;
              return (
                <li key={section.slug} className="shrink-0">
                  <Link
                    to={`${SETTINGS_PATH}/${section.slug}`}
                    aria-current={section.slug === current.slug ? 'page' : undefined}
                    className={linkClass}
                    // Trocar de seção não é trocar de tela: a rolagem fica onde está.
                    preventScrollReset
                  >
                    <Icon aria-hidden="true" />
                    {t(section.labelKey)}
                  </Link>
                </li>
              );
            })}
          </ul>
        </nav>
        <section
          key={current.slug}
          aria-labelledby="secao-titulo"
          className="grid max-w-3xl min-w-0 animate-fade-in content-start gap-5"
        >
          <h2
            id="secao-titulo"
            tabIndex={-1}
            className="font-display text-2xl leading-snug font-medium text-ink outline-none"
          >
            {sectionTitle}
          </h2>
          <SectionBody slug={current.slug} />
        </section>
      </div>
    </>
  );
}
