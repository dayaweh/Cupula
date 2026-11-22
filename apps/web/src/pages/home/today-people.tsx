import { useT } from '@cupula/i18n/react';
import { Button, Card, CardHeader, CardTitle, useToast } from '@cupula/ui';
import { UsersRound } from 'lucide-react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useMarkPersonContacted, usePeopleOverview } from '../../api/people-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { formatMonthDay, lastContactLabel, overdueLabel } from '../people/people-format.ts';
import { PersonAvatar } from '../people/person-avatar.tsx';

function ContactRow({
  personId,
  name,
  photoFileId,
  lastContactDay,
  nextDueDay,
}: {
  readonly personId: string;
  readonly name: string;
  readonly photoFileId: string | null;
  readonly lastContactDay: string | null;
  readonly nextDueDay: string;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const contact = useMarkPersonContacted();

  return (
    <li data-area="people" className="flex min-w-0 items-center gap-2 text-sm">
      <PersonAvatar name={name} photoFileId={photoFileId} size="sm" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <Link
          to={`/pessoas/${personId}`}
          className="truncate font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          <bdi>{name}</bdi>
        </Link>
        <p className="flex flex-wrap items-center gap-x-1.5 text-ink-3">
          <span>{lastContactLabel(lastContactDay, t)}</span>
          <span aria-hidden="true">·</span>
          <span className="font-medium text-danger-ink">{overdueLabel(nextDueDay, t)}</span>
        </p>
      </div>
      <Button
        variant="secondary"
        size="sm"
        className="shrink-0 max-sm:min-h-11"
        aria-label={t('people.inicio.contactAlt', { name })}
        disabled={contact.isPending}
        onClick={() => {
          void contact
            .mutateAsync(personId)
            .then(() => {
              toast({ tone: 'success', title: t('people.inicio.contacted', { name }) });
            })
            .catch((error: unknown) => {
              notifyError(error, t('people.inicio.contactFailed'));
            });
        }}
      >
        {t('people.inicio.contact')}
      </Button>
    </li>
  );
}

export function TodayPeople() {
  const t = useT();
  const overview = usePeopleOverview();
  const data = overview.data;

  if (data !== undefined && data.birthdays.length === 0 && data.toContact.length === 0) return null;

  return (
    <Card
      padding="lg"
      role="region"
      aria-labelledby="inicio-pessoas-titulo"
      data-area="people"
      className="grid gap-3"
    >
      <CardHeader className="mb-0">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
        >
          <UsersRound className="size-5" />
        </span>
        <CardTitle id="inicio-pessoas-titulo">{t('people.pages.title')}</CardTitle>
      </CardHeader>

      {overview.isPending ? (
        <LoadingRows label={t('people.inicio.loading')} rows={2} />
      ) : overview.isError ? (
        <LoadError
          size="sm"
          title={t('people.inicio.errorTitle')}
          error={overview.error}
          onRetry={() => {
            void overview.refetch();
          }}
        />
      ) : data === undefined ? null : (
        <>
          {data.birthdays.length === 0 ? null : (
            <section aria-labelledby="inicio-pessoas-aniversarios" className="grid gap-2">
              <h3 id="inicio-pessoas-aniversarios" className="text-sm font-medium text-ink-2">
                {t('people.inicio.birthdaysTitle')}
              </h3>
              <ul className="grid gap-1.5">
                {data.birthdays.map((item) => (
                  <li
                    key={item.personId}
                    data-area="people"
                    className="flex min-w-0 items-center gap-2 text-sm"
                  >
                    <PersonAvatar name={item.name} photoFileId={item.photoFileId} size="sm" />
                    <div className="grid min-w-0 gap-0.5">
                      <Link
                        to={`/pessoas/${item.personId}`}
                        className="truncate font-medium text-ink underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                      >
                        <bdi>{item.name}</bdi>
                      </Link>
                      <p className="flex flex-wrap items-center gap-x-1.5 text-ink-3">
                        <span className="tabular-nums">{formatMonthDay(item.day)}</span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.age === null
                            ? t('people.birthdays.noYear')
                            : t('people.birthdays.age', { count: item.age })}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {item.daysUntil === 0
                            ? t('people.birthdays.today')
                            : t('people.birthdays.daysUntil', { count: item.daysUntil })}
                        </span>
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}
          {data.toContact.length === 0 ? null : (
            <section aria-labelledby="inicio-pessoas-contatar" className="grid gap-2">
              <h3 id="inicio-pessoas-contatar" className="text-sm font-medium text-ink-2">
                {t('people.inicio.toContactTitle')}
              </h3>
              <ul className="grid gap-1.5">
                {data.toContact.map((item) => (
                  <ContactRow
                    key={item.personId}
                    personId={item.personId}
                    name={item.name}
                    photoFileId={item.photoFileId}
                    lastContactDay={item.lastContactDay}
                    nextDueDay={item.nextDueDay}
                  />
                ))}
              </ul>
            </section>
          )}
          <p className="flex flex-wrap gap-x-4 gap-y-1">
            {data.birthdays.length === 0 ? null : (
              <Link
                to="/pessoas/aniversarios"
                className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                {t('people.inicio.seeBirthdays')}
              </Link>
            )}
            {data.toContact.length === 0 ? null : (
              <Link
                to="/pessoas/a-contatar"
                className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                {t('people.inicio.seeToContact')}
              </Link>
            )}
          </p>
        </>
      )}
    </Card>
  );
}
