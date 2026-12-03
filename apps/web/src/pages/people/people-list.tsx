import type { PersonSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Card, cn } from '@cupula/ui';
import { useId, type KeyboardEvent } from 'react';
import { Link } from 'react-router';
import { PersonAvatar } from './person-avatar.tsx';
import { AREA_BY_PALETTE, cadenceLabel, formatMonthDay } from './people-format.ts';

function PersonCircles({ person }: { readonly person: PersonSummary }) {
  if (person.circles.length === 0) return null;
  return (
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
  );
}

function PersonRow({ person }: { readonly person: PersonSummary }) {
  const t = useT();
  const titleId = useId();
  const companyLine = [person.company, person.role].filter(
    (value): value is string => value !== null,
  );
  const cadence = cadenceLabel(person, t);

  return (
    <Card role="article" aria-labelledby={titleId} padding="md">
      <div className="flex min-w-0 items-start gap-3">
        <PersonAvatar name={person.name} photoFileId={person.photoFileId} />
        <div className="grid min-w-0 grid-cols-1 flex-1 gap-1">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <Link
              id={titleId}
              to={`/pessoas/${person.id}`}
              data-person-link="true"
              className="font-display text-lg leading-snug font-medium [overflow-wrap:anywhere] text-ink underline-offset-4 hover:underline"
            >
              <bdi>{person.name}</bdi>
            </Link>
            {person.nickname === null ? null : (
              <p className="min-w-0 text-sm text-ink-2">
                <bdi>{person.nickname}</bdi>
              </p>
            )}
          </div>

          {companyLine.length === 0 ? null : (
            <p className="text-sm text-ink-3">
              <bdi>{companyLine.join(' · ')}</bdi>
            </p>
          )}

          <PersonCircles person={person} />

          {person.nextBirthday === null ? null : (
            <p className="text-sm text-ink-2">
              {t('people.card.birthday', { day: formatMonthDay(person.nextBirthday.day) })}
            </p>
          )}

          {cadence === null ? null : (
            <p
              className={cn('text-sm', person.isDue ? 'font-medium text-danger-ink' : 'text-ink-2')}
            >
              {cadence}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

export interface PeopleListProps {
  readonly items: readonly PersonSummary[];
  readonly label: string;
}

export function PeopleList({ items, label }: PeopleListProps) {
  const onKeyDown = (event: KeyboardEvent<HTMLUListElement>) => {
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    if (!keys.includes(event.key)) return;
    const links = Array.from(
      event.currentTarget.querySelectorAll<HTMLElement>('[data-person-link]'),
    );
    const current = links.indexOf(document.activeElement as HTMLElement);
    if (current < 0) return;
    const last = links.length - 1;
    const target =
      event.key === 'Home'
        ? 0
        : event.key === 'End'
          ? last
          : event.key === 'ArrowDown'
            ? Math.min(last, current + 1)
            : Math.max(0, current - 1);
    event.preventDefault();
    links[target]?.focus();
  };

  return (
    <ul aria-label={label} className="grid gap-2" onKeyDown={onKeyDown}>
      {items.map((person) => (
        <li key={person.id} className="min-w-0">
          <PersonRow person={person} />
        </li>
      ))}
    </ul>
  );
}
