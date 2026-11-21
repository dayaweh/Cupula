import { useT } from '@cupula/i18n/react';
import { Link, useParams } from 'react-router';
import { usePerson } from '../../api/people-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

export function PersonPage() {
  const t = useT();
  const { personId = '' } = useParams();
  const person = usePerson(personId);
  useDocumentTitle(person.data?.name ?? t('people.pages.title'));

  if (person.isPending) {
    return <LoadingRows label={t('people.person.loading')} rows={4} />;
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
    <div data-area="people" className="grid gap-4">
      <p>
        <Link
          to="/pessoas"
          className="font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          {t('people.person.back')}
        </Link>
      </p>
      <h1 className="font-display text-3xl text-ink">
        <bdi>{person.data.name}</bdi>
      </h1>
      <p className="text-md text-ink-2">{t('people.person.placeholder')}</p>
    </div>
  );
}
