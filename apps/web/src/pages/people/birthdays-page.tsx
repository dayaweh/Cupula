import type { PersonBirthdayItem } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { zonedParts } from '@cupula/i18n';
import { Card, Field, Select } from '@cupula/ui';
import { useId, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { useBirthdays } from '../../api/people-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { PeopleChrome } from './people-page.tsx';
import { PersonAvatar } from './person-avatar.tsx';
import { daysUntilMonthDay, formatMonthDay, monthName, todayDayKey } from './people-format.ts';

function BirthdayCard({ item }: { readonly item: PersonBirthdayItem }) {
  const t = useT();
  const titleId = useId();
  const [now] = useState(() => Date.now());
  const today = todayDayKey(now);
  const currentMonth = zonedParts(now).month;
  const until = daysUntilMonthDay(item.day, today);
  const isToday = Number(item.day.slice(0, 2)) === currentMonth && until === 0;

  return (
    <Card role="article" aria-labelledby={titleId} padding="md">
      <div className="flex min-w-0 items-start gap-3">
        <PersonAvatar name={item.name} photoFileId={item.photoFileId} />
        <div className="grid min-w-0 flex-1 gap-0.5">
          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <Link
              id={titleId}
              to={`/pessoas/${item.personId}?aba=datas`}
              className="font-display text-lg leading-snug font-medium text-ink underline-offset-4 hover:underline"
            >
              <bdi>{item.name}</bdi>
            </Link>
            <p className="text-sm text-ink-2">{formatMonthDay(item.day)}</p>
          </div>
          <p className="text-sm text-ink-2">
            {item.age === null
              ? t('people.birthdays.noYear')
              : t('people.birthdays.age', { count: item.age })}
          </p>
          {isToday ? (
            <p className="text-sm font-medium text-area-deep">{t('people.birthdays.today')}</p>
          ) : (
            <p className="text-sm text-ink-3">
              {t('people.birthdays.daysUntil', { count: until })}
            </p>
          )}
        </div>
      </div>
    </Card>
  );
}

export function BirthdaysPage() {
  const t = useT();
  const [params, setParams] = useSearchParams();
  const [month, setMonth] = useState(() => {
    const fromUrl = Number(params.get('mes'));
    if (Number.isInteger(fromUrl) && fromUrl >= 1 && fromUrl <= 12) return fromUrl;
    return zonedParts(Date.now()).month;
  });
  const birthdays = useBirthdays(month);
  const items = birthdays.data?.items ?? [];

  const changeMonth = (value: number) => {
    setMonth(value);
    const next = new URLSearchParams(params);
    next.set('mes', String(value));
    setParams(next, { replace: true });
  };

  return (
    <PeopleChrome active="birthdays">
      <div role="region" aria-label={t('people.birthdays.label')} className="grid gap-4">
        <Field label={t('people.birthdays.month')}>
          <Select
            value={String(month)}
            onChange={(event) => {
              changeMonth(Number(event.target.value));
            }}
          >
            {Array.from({ length: 12 }, (_, index) => index + 1).map((value) => (
              <option key={value} value={value}>
                {monthName(value)}
              </option>
            ))}
          </Select>
        </Field>

        {birthdays.isPending ? (
          <LoadingRows label={t('people.birthdays.loading')} rows={4} />
        ) : birthdays.isError ? (
          <LoadError
            title={t('people.birthdays.errorTitle')}
            error={birthdays.error}
            onRetry={() => {
              void birthdays.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <p className="text-md text-ink-2">
            {t('people.birthdays.empty', { month: monthName(month).toLocaleLowerCase('pt-BR') })}
          </p>
        ) : (
          <>
            <p className="text-sm text-ink-3" aria-live="polite">
              {t('people.birthdays.count', { count: items.length })}
            </p>
            <ul aria-label={monthName(month)} className="grid gap-2">
              {items.map((item) => (
                <li key={item.personId} className="min-w-0">
                  <BirthdayCard item={item} />
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </PeopleChrome>
  );
}
