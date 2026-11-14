import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { EmptyState, PageHeader, type AreaId } from '@cupula/ui';
import { AREAS } from '../areas.ts';
import { useDocumentTitle } from '../shell/document-title.ts';

type FutureAreaId = Exclude<AreaId, 'home'>;

const areaCopy = {
  calendar: { description: 'areas.calendar.description', future: 'areas.calendar.future' },
  notes: { description: 'areas.notes.description', future: 'areas.notes.future' },
  goals: { description: 'areas.goals.description', future: 'areas.goals.future' },
  finance: { description: 'areas.finance.description', future: 'areas.finance.future' },
  projects: { description: 'areas.projects.description', future: 'areas.projects.future' },
  people: { description: 'areas.people.description', future: 'areas.people.future' },
  travel: { description: 'areas.travel.description', future: 'areas.travel.future' },
  dreams: { description: 'areas.dreams.description', future: 'areas.dreams.future' },
} as const satisfies Record<FutureAreaId, { description: MessageKey; future: MessageKey }>;

/** Página de uma área que ainda não foi construída: diz isso, sem inventar funcionalidade. */
export function AreaPlaceholderPage({ area }: { area: FutureAreaId }) {
  const t = useT();
  const definition = AREAS.find((item) => item.id === area);
  const title = definition ? t(definition.labelKey) : '';
  const Icon = definition?.icon;
  useDocumentTitle(title);

  return (
    <>
      <PageHeader
        title={title}
        description={t(areaCopy[area].description)}
        icon={Icon ? <Icon aria-hidden="true" /> : undefined}
      />
      <EmptyState size="lg" title={t('areas.comingSoon')} description={t(areaCopy[area].future)} />
    </>
  );
}
