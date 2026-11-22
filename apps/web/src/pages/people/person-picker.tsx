import { LIMITS, type PersonRef } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, IconButton, Input } from '@cupula/ui';
import { useQuery } from '@tanstack/react-query';
import { X } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { listPeople } from '../../api/people.ts';
import { PersonAvatar } from './person-avatar.tsx';

export const PERSON_PICKER_SEARCH_LIMIT = 8;

export interface PersonPickerProps {
  readonly value: readonly PersonRef[];
  readonly onChange: (people: readonly PersonRef[]) => void;
  readonly max?: number;
  readonly label?: string;
  readonly disabled?: boolean;
  readonly error?: string | undefined;
  readonly help?: string | undefined;
}

export function PersonPicker({
  value,
  onChange,
  max = LIMITS.eventPeople,
  label,
  disabled = false,
  error,
  help,
}: PersonPickerProps) {
  const t = useT();
  const groupId = useId();
  const [term, setTerm] = useState('');
  const query = term.trim();
  const search = useQuery({
    queryKey: ['people', 'picker', query] as const,
    queryFn: ({ signal }) => listPeople({ q: query, limit: PERSON_PICKER_SEARCH_LIMIT }, signal),
    enabled: query.length > 0 && !disabled,
  });

  const selectedIds = new Set(value.map((person) => person.id));
  const atLimit = value.length >= max;
  const results = (search.data?.items ?? [])
    .filter((person) => !selectedIds.has(person.id))
    .slice(0, PERSON_PICKER_SEARCH_LIMIT);

  const add = (person: PersonRef) => {
    if (atLimit) return;
    onChange([...value, person]);
    setTerm('');
  };

  const remove = (id: string) => {
    onChange(value.filter((person) => person.id !== id));
  };

  return (
    <div role="group" aria-labelledby={groupId} className="grid min-w-0 gap-2">
      <span id={groupId} className="text-md font-medium text-ink">
        {label ?? t('people.picker.label')}
      </span>

      {value.length === 0 ? (
        <p className="text-sm text-ink-3">{t('people.picker.noSelected')}</p>
      ) : (
        <ul aria-label={t('people.picker.selected')} className="flex flex-wrap gap-2">
          {value.map((person) => (
            <li
              key={person.id}
              className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-line bg-surface-2 py-0.5 pr-1 pl-0.5"
            >
              <Link
                to={`/pessoas/${encodeURIComponent(person.id)}`}
                aria-label={person.name}
                className="inline-flex min-w-0 items-center gap-1.5 rounded-full focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
              >
                <PersonAvatar name={person.name} photoFileId={person.photoFileId} size="sm" />
                <span className="min-w-0 text-sm text-ink">
                  <bdi>{person.name}</bdi>
                </span>
              </Link>
              <IconButton
                size="sm"
                label={t('people.picker.remove', { name: person.name })}
                disabled={disabled}
                onClick={() => {
                  remove(person.id);
                }}
              >
                <X aria-hidden="true" />
              </IconButton>
            </li>
          ))}
        </ul>
      )}

      {atLimit ? (
        <p className="text-sm text-ink-3">{t('people.picker.limitReached', { count: max })}</p>
      ) : null}

      <Field label={t('people.picker.search')} help={help} error={error}>
        <Input
          type="search"
          value={term}
          disabled={disabled || atLimit}
          placeholder={t('people.picker.searchPlaceholder')}
          onChange={(event) => {
            setTerm(event.target.value);
          }}
        />
      </Field>

      <div aria-live="polite" className="grid gap-1">
        {query.length === 0 ? null : search.isPending ? (
          <p className="text-sm text-ink-3">{t('people.picker.loading')}</p>
        ) : search.isError ? (
          <p className="text-sm font-medium text-danger-ink">{t('people.picker.error')}</p>
        ) : results.length === 0 ? (
          <p className="text-sm text-ink-3">{t('people.picker.empty')}</p>
        ) : (
          <ul className="grid gap-1">
            {results.map((person) => (
              <li key={person.id}>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="w-full justify-start"
                  disabled={disabled || atLimit}
                  onClick={() => {
                    add(person);
                  }}
                >
                  <PersonAvatar name={person.name} photoFileId={person.photoFileId} size="sm" />
                  <bdi>{person.name}</bdi>
                  {person.nickname === null ? null : (
                    <span className="text-sm text-ink-3">
                      <bdi>{person.nickname}</bdi>
                    </span>
                  )}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      <p className="text-sm text-ink-3">{t('people.picker.limit', { count: max })}</p>
    </div>
  );
}
