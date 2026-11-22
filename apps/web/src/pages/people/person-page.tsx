import { useT } from '@cupula/i18n/react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cupula/ui';
import { useCallback, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { usePerson } from '../../api/people-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { PersonDates } from './person-dates.tsx';
import { PersonDetailHeader } from './person-detail-header.tsx';
import { PersonDetailNotes } from './person-detail-notes.tsx';
import { PersonDetailOverview } from './person-detail-overview.tsx';
import { PersonForm } from './person-form.tsx';
import { PersonInteractions } from './person-interactions.tsx';
import { PersonTrips } from './person-trips.tsx';

const TABS = ['visao', 'interacoes', 'notas', 'datas'] as const;
type PersonTab = (typeof TABS)[number];

const TAB_LABEL_KEY = {
  visao: 'people.person.tabOverview',
  interacoes: 'people.person.tabInteractions',
  notas: 'people.person.tabNotes',
  datas: 'people.person.tabDates',
} as const;

function tabOf(value: string | null): PersonTab {
  return TABS.includes(value as PersonTab) ? (value as PersonTab) : 'visao';
}

export function PersonPage() {
  const t = useT();
  const { personId = '' } = useParams();
  const [params, setParams] = useSearchParams();
  const person = usePerson(personId);
  const active = tabOf(params.get('aba'));
  const [editing, setEditing] = useState(() => params.get('editar') === '1');
  useDocumentTitle(person.data?.name ?? t('people.pages.title'));

  const changeTab = useCallback(
    (value: string) => {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.set('aba', value);
          return next;
        },
        { replace: true },
      );
    },
    [setParams],
  );

  const changeEditing = (open: boolean) => {
    setEditing(open);
    if (!open) {
      setParams(
        (current) => {
          const next = new URLSearchParams(current);
          next.delete('editar');
          return next;
        },
        { replace: true },
      );
    }
  };

  if (person.isPending) {
    return (
      <div data-area="people" className="grid gap-4">
        <LoadingRows label={t('people.person.loading')} rows={4} />
      </div>
    );
  }

  if (person.isError) {
    return (
      <div data-area="people" className="grid gap-4">
        <LoadError
          title={t('people.person.errorTitle')}
          error={person.error}
          onRetry={() => {
            void person.refetch();
          }}
        />
        <p>
          <Link to="/pessoas">{t('people.person.back')}</Link>
        </p>
      </div>
    );
  }

  return (
    <div data-area="people" className="grid min-w-0 gap-6">
      <PersonDetailHeader person={person.data} />

      <Tabs value={active} onValueChange={changeTab} className="min-w-0">
        <TabsList aria-label={t('people.person.tabsLabel')}>
          {TABS.map((tab) => (
            <TabsTrigger key={tab} value={tab}>
              {t(TAB_LABEL_KEY[tab])}
            </TabsTrigger>
          ))}
        </TabsList>

        <TabsContent value="visao">
          <PersonDetailOverview person={person.data} />
          <PersonTrips personId={person.data.id} />
        </TabsContent>
        <TabsContent value="interacoes">
          <PersonInteractions person={person.data} />
        </TabsContent>
        <TabsContent value="notas">
          <PersonDetailNotes person={person.data} />
        </TabsContent>
        <TabsContent value="datas">
          <PersonDates person={person.data} />
        </TabsContent>
      </Tabs>

      <PersonForm open={editing} onOpenChange={changeEditing} personId={personId} />
    </div>
  );
}
