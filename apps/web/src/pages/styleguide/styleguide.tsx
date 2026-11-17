import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { PageHeader } from '@cupula/ui';
import { Palette } from 'lucide-react';
import { usePageTitle } from '../pages.tsx';
import { ChartsSection } from './charts.tsx';
import {
  AtmosphereSection,
  BadgesSection,
  ButtonsSection,
  CardsSection,
  ChoicesSection,
  FieldsSection,
  LoadingSection,
  OverlaysSection,
  PageHeaderSection,
  PreferencesSection,
  ProgressSection,
  ScrollSection,
  StatesSection,
  TabsSection,
  ToastsSection,
} from './components.tsx';
import {
  AreasSection,
  ColorsSection,
  IconsSection,
  MotionSection,
  RadiusSection,
  ShadowsSection,
  SpacingSection,
  TypeSection,
} from './foundations.tsx';

// Mesmos ids usados pelas seções, na ordem em que aparecem.
const index = [
  { id: 'preferencias', key: 'styleguide.sections.preferences' },
  { id: 'cores', key: 'styleguide.sections.colors' },
  { id: 'areas', key: 'styleguide.sections.areas' },
  { id: 'tipografia', key: 'styleguide.sections.type' },
  { id: 'espacamento', key: 'styleguide.sections.spacing' },
  { id: 'raios', key: 'styleguide.sections.radius' },
  { id: 'sombras', key: 'styleguide.sections.shadows' },
  { id: 'movimento', key: 'styleguide.sections.motion' },
  { id: 'icones', key: 'styleguide.sections.icons' },
  { id: 'botoes', key: 'styleguide.sections.buttons' },
  { id: 'campos', key: 'styleguide.sections.fields' },
  { id: 'selecao', key: 'styleguide.sections.choices' },
  { id: 'cartoes', key: 'styleguide.sections.cards' },
  { id: 'selos', key: 'styleguide.sections.badges' },
  { id: 'sobreposicoes', key: 'styleguide.sections.overlays' },
  { id: 'abas', key: 'styleguide.sections.tabs' },
  { id: 'avisos', key: 'styleguide.sections.toasts' },
  { id: 'progresso', key: 'styleguide.sections.progress' },
  { id: 'graficos', key: 'styleguide.sections.charts' },
  { id: 'carregando', key: 'styleguide.sections.loading' },
  { id: 'estados', key: 'styleguide.sections.states' },
  { id: 'cabecalho', key: 'styleguide.sections.pageHeader' },
  { id: 'atmosfera', key: 'styleguide.sections.atmosphere' },
  { id: 'rolagem', key: 'styleguide.sections.scroll' },
] as const satisfies readonly { id: string; key: MessageKey }[];

/** Página interna: todos os tokens e componentes, em todos os estados. */
export function StyleguidePage() {
  const t = useT();
  usePageTitle(t('styleguide.title'));
  return (
    <>
      <PageHeader
        title={t('styleguide.title')}
        description={t('styleguide.description')}
        icon={<Palette aria-hidden="true" />}
      />
      <nav aria-label={t('styleguide.index')} className="mb-8">
        <ul className="flex flex-wrap gap-x-5 gap-y-2 text-md">
          {index.map((item) => (
            <li key={item.id}>
              <a
                href={`#${item.id}`}
                className="rounded-sm text-ink-2 underline decoration-line-strong underline-offset-4 transition-colors duration-(--dur-1) ease-soft hover:text-action-ink hover:decoration-action"
              >
                {t(item.key)}
              </a>
            </li>
          ))}
        </ul>
      </nav>
      <PreferencesSection />
      <ColorsSection />
      <AreasSection />
      <TypeSection />
      <SpacingSection />
      <RadiusSection />
      <ShadowsSection />
      <MotionSection />
      <IconsSection />
      <ButtonsSection />
      <FieldsSection />
      <ChoicesSection />
      <CardsSection />
      <BadgesSection />
      <OverlaysSection />
      <TabsSection />
      <ToastsSection />
      <ProgressSection />
      <ChartsSection />
      <LoadingSection />
      <StatesSection />
      <PageHeaderSection />
      <AtmosphereSection />
      <ScrollSection />
    </>
  );
}
