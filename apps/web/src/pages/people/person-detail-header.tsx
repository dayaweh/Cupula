import type { PersonDetail } from '@cupula/contracts';
import { PERSON_SNOOZE_DAYS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useToast,
} from '@cupula/ui';
import { Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useMarkPersonContacted, usePerson, useSnoozePerson } from '../../api/people-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { PersonAvatar } from './person-avatar.tsx';
import { PersonDeleteDialog } from './person-detail-delete.tsx';
import { AREA_BY_PALETTE, cadenceLabel, formatMonthDay, monthDay } from './people-format.ts';
import { PersonForm } from './person-form.tsx';
import { undoPersonActivity } from './person-undo.ts';

export interface PersonDetailHeaderProps {
  readonly person: PersonDetail;
}

export function PersonDetailHeader({ person }: PersonDetailHeaderProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const tags = useTags();
  const areas = useLifeAreas();
  const contact = useMarkPersonContacted();
  const snooze = useSnoozePerson();
  const [editing, setEditing] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const refresh = usePerson(person.id);

  const area = areas.data?.items.find((item) => item.id === person.lifeAreaId) ?? null;
  const tagNames = (tags.data?.items ?? []).filter((tag) => person.tagIds.includes(tag.id));
  const cadence =
    person.contactEveryDays === null
      ? t('people.person.cadenceOff')
      : t('people.person.cadenceOn', { count: person.contactEveryDays });
  const due = cadenceLabel(person, t);
  const companyLine = [person.company, person.role].filter(
    (value): value is string => value !== null,
  );
  const birthdayDay =
    person.birthday === null
      ? null
      : formatMonthDay(monthDay(person.birthday.month, person.birthday.day));

  const offerUndo = (entityType: string, title: string, name: string) => {
    toast({
      tone: 'success',
      title,
      action: {
        label: t('people.person.undo'),
        altText: t('people.person.undoAlt', { name }),
        onClick: () => {
          void (async () => {
            try {
              const restored = await undoPersonActivity([entityType], person.id);
              if (!restored) {
                toast({ tone: 'danger', title: t('people.person.undoFailed') });
                return;
              }
              await refresh.refetch();
              toast({ tone: 'success', title: t('people.person.undone') });
            } catch (error) {
              notifyError(error, t('people.person.undoFailed'));
            }
          })();
        },
      },
    });
  };

  const markContacted = () => {
    contact.mutate(person.id, {
      onSuccess: () => {
        const title = t('people.person.contacted', { name: person.name });
        setAnnouncement(title);
        offerUndo('person_contact', title, person.name);
      },
      onError: (error) => {
        notifyError(error, t('people.person.contactFailed'));
      },
    });
  };

  const snoozeFor = (days: 1 | 3 | 7) => {
    snooze.mutate(
      { id: person.id, input: { days } },
      {
        onSuccess: () => {
          const title = t('people.person.snoozed', { name: person.name });
          setAnnouncement(title);
          offerUndo('person_cadence', title, person.name);
        },
        onError: (error) => {
          notifyError(error, t('people.person.snoozeFailed'));
        },
      },
    );
  };

  return (
    <header className="grid min-w-0 grid-cols-1 gap-5">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      <div className="flex flex-wrap items-start gap-x-6 gap-y-4">
        <div className="flex min-w-0 flex-1 basis-80 items-start gap-4">
          <PersonAvatar name={person.name} photoFileId={person.photoFileId} size="xl" />
          <div className="grid min-w-0 grid-cols-1 gap-1.5">
            <h1 className="font-display text-3xl leading-snug font-normal [overflow-wrap:anywhere] text-ink sm:text-4xl">
              <bdi>{person.name}</bdi>
            </h1>
            {person.nickname === null ? null : (
              <p className="text-md text-ink-2">
                <bdi>{person.nickname}</bdi>
              </p>
            )}
            {companyLine.length === 0 ? null : (
              <p className="text-md text-ink-2">
                <bdi>{companyLine.join(' · ')}</bdi>
              </p>
            )}
            <p className="text-sm text-ink-2">
              {person.birthday === null || birthdayDay === null
                ? t('people.person.noBirthday')
                : person.birthday.year === null || person.birthday.year === undefined
                  ? t('people.person.birthday', { day: birthdayDay })
                  : t('people.person.birthdayWithYear', {
                      day: birthdayDay,
                      year: String(person.birthday.year),
                    })}
            </p>
            <p className="text-sm text-ink-2">{cadence}</p>
            {due === null ? null : <p className="text-sm font-medium text-ink-2">{due}</p>}
          </div>
        </div>

        <div
          role="group"
          aria-label={t('people.person.actions', { name: person.name })}
          className="flex flex-wrap items-center gap-2"
        >
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Pencil aria-hidden="true" />}
            onClick={() => {
              setEditing(true);
            }}
          >
            {t('people.person.edit')}
          </Button>
          <Button
            className="max-sm:min-h-11"
            aria-label={t('people.person.contactAlt', { name: person.name })}
            loading={contact.isPending}
            onClick={markContacted}
          >
            {t('people.person.contact')}
          </Button>
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button
                variant="secondary"
                className="max-sm:min-h-11"
                aria-label={t('people.person.snoozeAlt', { name: person.name })}
                disabled={snooze.isPending}
              >
                {t('people.person.snooze')}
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
                  {t('people.person.snoozeDays', { count: days })}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            variant="ghost"
            className="text-danger-ink max-sm:min-h-11"
            iconStart={<Trash2 aria-hidden="true" />}
            onClick={() => {
              setDeleting(true);
            }}
          >
            {t('people.person.delete')}
          </Button>
        </div>
      </div>

      <dl className="grid min-w-0 gap-4 sm:grid-cols-3">
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('people.person.circlesLabel')}</dt>
          <dd>
            {person.circles.length === 0 ? (
              <span className="text-sm text-ink-3">{t('people.circles.empty')}</span>
            ) : (
              <ul className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-ink-2">
                {person.circles.map((circle) => (
                  <li
                    key={circle.id}
                    data-area={AREA_BY_PALETTE[circle.palette]}
                    className="inline-flex items-center gap-1.5"
                  >
                    <span aria-hidden="true" className="size-2 rounded-full bg-area-mid" />
                    <bdi>{circle.name}</bdi>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('people.person.tagsLabel')}</dt>
          <dd className="flex flex-wrap gap-1.5 text-sm text-ink-2">
            {tagNames.length === 0 ? (
              <span className="text-ink-3">—</span>
            ) : (
              tagNames.map((tag) => (
                <span key={tag.id} className="rounded-sm bg-surface-3 px-2 py-0.5">
                  <bdi>{tag.name}</bdi>
                </span>
              ))
            )}
          </dd>
        </div>
        <div className="grid gap-1">
          <dt className="text-xs text-ink-3 uppercase">{t('people.person.areaLabel')}</dt>
          <dd className="text-sm text-ink-2">
            {area === null ? <span className="text-ink-3">—</span> : <bdi>{area.name}</bdi>}
          </dd>
        </div>
      </dl>

      <p>
        <Link
          to="/pessoas"
          className="text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
        >
          {t('people.person.back')}
        </Link>
      </p>

      <PersonForm open={editing} onOpenChange={setEditing} personId={person.id} />
      <PersonDeleteDialog open={deleting} onOpenChange={setDeleting} person={person} />
    </header>
  );
}
