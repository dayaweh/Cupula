import type { PersonSummary } from '@cupula/contracts';
import { PERSON_SNOOZE_DAYS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Card,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  EmptyState,
  useToast,
} from '@cupula/ui';
import { useId } from 'react';
import { Link } from 'react-router';
import { listActivity } from '../../api/resources.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useMarkPersonContacted, useSnoozePerson, useToContact } from '../../api/people-hooks.ts';
import { useUndoActivity } from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { PeopleChrome } from './people-page.tsx';
import { PersonAvatar } from './person-avatar.tsx';
import { lastContactLabel, overdueLabel } from './people-format.ts';

type UndoEntity = 'person_contact' | 'person_cadence';

function ToContactCard({ person }: { readonly person: PersonSummary }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const contact = useMarkPersonContacted();
  const snooze = useSnoozePerson();
  const undo = useUndoActivity();
  const titleId = useId();

  const offerUndo = (entityType: UndoEntity, title: string, altText: string) => {
    void listActivity(undefined, 10)
      .then((page) => {
        const entry = page.items.find(
          (item) =>
            item.undoable &&
            item.entityType === entityType &&
            item.entityId === person.id &&
            item.undoneAt === null,
        );
        toast({
          tone: 'success',
          title,
          ...(entry === undefined
            ? {}
            : {
                action: {
                  label: t('people.toContact.undo'),
                  altText,
                  onClick: () => {
                    void undo
                      .mutateAsync(entry.id)
                      .then(() => {
                        toast({ tone: 'success', title: t('people.person.undone') });
                      })
                      .catch((error: unknown) => {
                        notifyError(error, t('people.toContact.undoFailed'));
                      });
                  },
                },
              }),
        });
      })
      .catch(() => {
        toast({ tone: 'success', title });
      });
  };

  const markContacted = () => {
    void contact
      .mutateAsync(person.id)
      .then(() => {
        offerUndo(
          'person_contact',
          t('people.toContact.contacted', { name: person.name }),
          t('people.toContact.undoAlt', { name: person.name }),
        );
      })
      .catch((error: unknown) => {
        notifyError(error, t('people.toContact.contactFailed'));
      });
  };

  const snoozeFor = (days: 1 | 3 | 7) => {
    void snooze
      .mutateAsync({ id: person.id, input: { days } })
      .then(() => {
        offerUndo(
          'person_cadence',
          t('people.toContact.snoozed', { name: person.name }),
          t('people.toContact.undoSnoozeAlt', { name: person.name }),
        );
      })
      .catch((error: unknown) => {
        notifyError(error, t('people.toContact.snoozeFailed'));
      });
  };

  return (
    <Card role="article" aria-labelledby={titleId} padding="md">
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
        <div className="flex min-w-0 items-start gap-3">
          <PersonAvatar name={person.name} photoFileId={person.photoFileId} />
          <div className="grid min-w-0 gap-0.5">
            <Link
              id={titleId}
              to={`/pessoas/${person.id}`}
              className="font-display text-lg leading-snug font-medium text-ink underline-offset-4 hover:underline"
            >
              <bdi>{person.name}</bdi>
            </Link>
            <p className="text-sm text-ink-2">{lastContactLabel(person.lastContactDay, t)}</p>
            {person.nextDueDay === null ? null : (
              <p className="text-sm font-medium text-danger-ink">
                {overdueLabel(person.nextDueDay, t)}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            className="max-sm:min-h-11"
            aria-label={t('people.toContact.contactAlt', { name: person.name })}
            onClick={markContacted}
            disabled={contact.isPending}
          >
            {t('people.toContact.contact')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                size="sm"
                className="max-sm:min-h-11"
                aria-label={t('people.toContact.snoozeAlt', { name: person.name })}
                disabled={snooze.isPending}
              >
                {t('people.toContact.snooze')}
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end">
              {PERSON_SNOOZE_DAYS.map((days) => (
                <DropdownMenuItem
                  key={days}
                  onSelect={() => {
                    snoozeFor(days);
                  }}
                >
                  {t('people.toContact.snoozeDays', { count: days })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </div>
    </Card>
  );
}

export function ToContactPage() {
  const t = useT();
  const list = useToContact();
  const items = list.data?.items ?? [];

  return (
    <PeopleChrome active="toContact">
      <div role="region" aria-label={t('people.toContact.label')} className="grid gap-4">
        {list.isPending ? (
          <LoadingRows label={t('people.toContact.loading')} rows={4} />
        ) : list.isError ? (
          <LoadError
            title={t('people.toContact.errorTitle')}
            error={list.error}
            onRetry={() => {
              void list.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            title={t('people.toContact.emptyTitle')}
            description={t('people.toContact.emptyDescription')}
            size="sm"
          />
        ) : (
          <>
            <p className="text-sm text-ink-3" aria-live="polite">
              {t('people.list.count', { count: items.length })}
            </p>
            <ul aria-label={t('people.toContact.label')} className="grid gap-2">
              {items.map((person) => (
                <li key={person.id} className="min-w-0">
                  <ToContactCard person={person} />
                </li>
              ))}
            </ul>
          </>
        )}
        <p className="text-center">
          <Link
            to="/pessoas"
            className="font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
          >
            {t('people.toContact.enableCadence')}
          </Link>
        </p>
      </div>
    </PeopleChrome>
  );
}
