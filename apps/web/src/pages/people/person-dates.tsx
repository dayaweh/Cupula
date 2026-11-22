import {
  LIMITS,
  personDateInputSchema,
  type PersonDate,
  type PersonDateInput,
  type PersonDetail,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Checkbox, Field, Input, Select, useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useAddPersonDate,
  useRemovePersonDate,
  useUpdatePerson,
  useUpdatePersonDate,
} from '../../api/people-hooks.ts';
import { formatMonthDay } from './person-detail-format.ts';
import { undoPersonActivity } from './person-undo.ts';
import { monthName } from './people-format.ts';

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

interface DateDraft {
  readonly label: string;
  readonly month: string;
  readonly day: string;
  readonly year: string;
  readonly yearly: boolean;
}

const EMPTY_DRAFT: DateDraft = { label: '', month: '', day: '', year: '', yearly: true };

function draftOf(date: PersonDate): DateDraft {
  return {
    label: date.label,
    month: String(date.month),
    day: String(date.day),
    year: date.year === null ? '' : String(date.year),
    yearly: date.yearly,
  };
}

function inputOf(draft: DateDraft): PersonDateInput {
  return {
    label: draft.label.trim(),
    month: Number(draft.month),
    day: Number(draft.day),
    ...(draft.year.trim() === '' ? {} : { year: Number(draft.year) }),
    yearly: draft.yearly,
  };
}

interface DateFieldsProps {
  readonly draft: DateDraft;
  readonly onChange: (draft: DateDraft) => void;
}

function DateFields({ draft, onChange }: DateFieldsProps) {
  const t = useT();
  return (
    <div className="grid items-end gap-2 sm:grid-cols-[1.4fr_1fr_0.7fr_0.8fr_auto]">
      <Field label={t('people.dates.labelField')}>
        <Input
          value={draft.label}
          maxLength={LIMITS.personDateLabel}
          onChange={(event) => {
            onChange({ ...draft, label: event.target.value });
          }}
        />
      </Field>
      <Field label={t('people.dates.month')}>
        <Select
          value={draft.month}
          onChange={(event) => {
            onChange({ ...draft, month: event.target.value });
          }}
        >
          <option value="">—</option>
          {MONTHS.map((month) => (
            <option key={month} value={month}>
              {monthName(month)}
            </option>
          ))}
        </Select>
      </Field>
      <Field label={t('people.dates.day')}>
        <Input
          type="number"
          inputMode="numeric"
          min={1}
          max={31}
          value={draft.day}
          onChange={(event) => {
            onChange({ ...draft, day: event.target.value });
          }}
        />
      </Field>
      <Field label={t('people.dates.yearOptional')}>
        <Input
          type="number"
          inputMode="numeric"
          min={LIMITS.peopleBirthYearMin}
          max={LIMITS.peopleBirthYearMax}
          value={draft.year}
          onChange={(event) => {
            onChange({ ...draft, year: event.target.value });
          }}
        />
      </Field>
      <label className="inline-flex items-center gap-2 pb-2 text-sm text-ink-2">
        <Checkbox
          checked={draft.yearly}
          onCheckedChange={(checked) => {
            onChange({ ...draft, yearly: checked === true });
          }}
        />
        {t('people.dates.yearly')}
      </label>
    </div>
  );
}

export interface PersonDatesProps {
  readonly person: PersonDetail;
}

export function PersonDates({ person }: PersonDatesProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdatePerson();
  const addDate = useAddPersonDate();
  const updateDate = useUpdatePersonDate();
  const removeDate = useRemovePersonDate();
  const client = useQueryClient();

  const [month, setMonth] = useState(person.birthday === null ? '' : String(person.birthday.month));
  const [day, setDay] = useState(person.birthday === null ? '' : String(person.birthday.day));
  const [year, setYear] = useState(
    person.birthday?.year === null || person.birthday?.year === undefined
      ? ''
      : String(person.birthday.year),
  );
  const [remindDays, setRemindDays] = useState(String(person.remindDaysBefore));
  const [remindError, setRemindError] = useState<string | null>(null);
  const [draft, setDraft] = useState<DateDraft>(EMPTY_DRAFT);
  const [draftError, setDraftError] = useState<string | null>(null);
  const [editing, setEditing] = useState<{ id: string; revision: number; draft: DateDraft } | null>(
    null,
  );

  const saveBirthday = () => {
    const birthday =
      month === '' && day === '' && year === ''
        ? null
        : {
            month: Number(month),
            day: Number(day),
            ...(year === '' ? {} : { year: Number(year) }),
          };
    update.mutate(
      { id: person.id, input: { baseRevision: person.revision, birthday } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('people.dates.birthdaySaved') });
        },
        onError: (error) => {
          notifyError(error, t('people.dates.birthdayFailed'));
        },
      },
    );
  };

  const saveReminder = () => {
    if (
      remindDays.trim() === '' ||
      !Number.isInteger(Number(remindDays)) ||
      Number(remindDays) < 0 ||
      Number(remindDays) > LIMITS.personRemindDaysMax
    ) {
      setRemindError(t('people.dates.invalid'));
      return;
    }
    setRemindError(null);
    update.mutate(
      {
        id: person.id,
        input: { baseRevision: person.revision, remindDaysBefore: Number(remindDays) },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('people.dates.reminderSaved') });
        },
        onError: (error) => {
          notifyError(error, t('people.dates.reminderFailed'));
        },
      },
    );
  };

  const submitDraft = () => {
    const parsed = personDateInputSchema.safeParse(inputOf(draft));
    if (!parsed.success) {
      setDraftError(parsed.error.issues[0]?.message ?? t('people.dates.invalid'));
      return;
    }
    setDraftError(null);
    addDate.mutate(
      { id: person.id, input: parsed.data },
      {
        onSuccess: () => {
          setDraft(EMPTY_DRAFT);
          toast({ tone: 'success', title: t('people.dates.added') });
        },
        onError: (error) => {
          notifyError(error, t('people.dates.failed'));
        },
      },
    );
  };

  const submitEdit = () => {
    if (editing === null) return;
    const parsed = personDateInputSchema.safeParse(inputOf(editing.draft));
    if (!parsed.success) {
      setDraftError(parsed.error.issues[0]?.message ?? t('people.dates.invalid'));
      return;
    }
    setDraftError(null);
    updateDate.mutate(
      {
        id: person.id,
        dateId: editing.id,
        input: { baseRevision: editing.revision, ...parsed.data },
      },
      {
        onSuccess: () => {
          setEditing(null);
          toast({ tone: 'success', title: t('people.dates.saved') });
        },
        onError: (error) => {
          notifyError(error, t('people.dates.failed'));
        },
      },
    );
  };

  const deleteDate = (date: PersonDate) => {
    removeDate.mutate(
      { id: person.id, dateId: date.id },
      {
        onSuccess: () => {
          toast({
            tone: 'neutral',
            title: t('people.dates.deleted'),
            action: {
              label: t('people.person.undo'),
              altText: t('people.dates.undoAlt'),
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await undoPersonActivity(['person_date_delete'], date.id);
                    if (!restored) {
                      toast({ tone: 'danger', title: t('people.person.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: ['people'] });
                    toast({ tone: 'success', title: t('people.person.undone') });
                  } catch (error) {
                    notifyError(error, t('people.person.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('people.dates.deleteFailed'));
        },
      },
    );
  };

  const age = person.nextBirthday?.age ?? null;

  return (
    <div role="region" aria-label={t('people.dates.label')} className="grid gap-4">
      <Card padding="md" className="grid content-start gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.dates.birthdayTitle')}
        </h2>
        <form
          className="grid gap-3 sm:grid-cols-3"
          aria-label={t('people.dates.birthdayTitle')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            saveBirthday();
          }}
        >
          <Field label={t('people.dates.month')}>
            <Select
              value={month}
              onChange={(event) => {
                setMonth(event.target.value);
              }}
            >
              <option value="">—</option>
              {MONTHS.map((item) => (
                <option key={item} value={item}>
                  {monthName(item)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('people.dates.day')}>
            <Select
              value={day}
              onChange={(event) => {
                setDay(event.target.value);
              }}
            >
              <option value="">—</option>
              {DAYS.map((item) => (
                <option key={item} value={item}>
                  {item}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('people.dates.yearOptional')}>
            <Input
              type="number"
              inputMode="numeric"
              min={LIMITS.peopleBirthYearMin}
              max={LIMITS.peopleBirthYearMax}
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
              }}
            />
          </Field>
          <div className="flex flex-wrap gap-2 sm:col-span-3">
            <Button type="submit" size="sm" loading={update.isPending}>
              {t('people.dates.saveBirthday')}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={() => {
                setMonth('');
                setDay('');
                setYear('');
              }}
            >
              {t('people.dates.removeBirthday')}
            </Button>
          </div>
        </form>
        {month === '2' && day === '29' ? (
          <p className="text-sm text-ink-3">{t('people.dates.leapHint')}</p>
        ) : null}
        <p className="text-sm text-ink-2">
          {person.birthday === null
            ? t('people.person.noBirthday')
            : age === null
              ? t('people.dates.withoutYear')
              : t('people.dates.age', { count: age })}
        </p>
      </Card>

      <Card padding="md" className="grid content-start gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.dates.reminderTitle')}
        </h2>
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,14rem)_auto] sm:items-end"
          aria-label={t('people.dates.reminderTitle')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            saveReminder();
          }}
        >
          <Field
            label={t('people.dates.reminderDays')}
            help={t('people.dates.reminderHint')}
            error={remindError ?? undefined}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={LIMITS.personRemindDaysMax}
              value={remindDays}
              placeholder="3"
              onChange={(event) => {
                setRemindDays(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" size="sm" loading={update.isPending}>
            {t('people.dates.save')}
          </Button>
        </form>
      </Card>

      <Card padding="md" className="grid content-start gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.dates.customTitle')}
        </h2>
        {person.dates.length === 0 ? (
          <p className="text-sm text-ink-3">{t('people.dates.empty')}</p>
        ) : (
          <ul className="grid gap-3">
            {person.dates.map((date) => (
              <li key={date.id} className="grid gap-2">
                {editing?.id === date.id ? (
                  <form
                    className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3"
                    aria-label={t('people.dates.editTitle')}
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault();
                      submitEdit();
                    }}
                  >
                    <DateFields
                      draft={editing.draft}
                      onChange={(next) => {
                        setEditing({ ...editing, draft: next });
                      }}
                    />
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" size="sm" loading={updateDate.isPending}>
                        {t('people.dates.save')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditing(null);
                          setDraftError(null);
                        }}
                      >
                        {t('people.dates.cancel')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="text-md font-medium text-ink">
                      <bdi>{date.label}</bdi>
                    </p>
                    <span className="text-sm text-ink-2 tabular-nums">
                      {formatMonthDay(date.month, date.day)}
                      {date.year === null ? '' : `/${date.year}`}
                      {date.yearly ? t('people.dates.yearlySuffix') : ''}
                    </span>
                    <div className="flex flex-wrap gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={`${t('people.dates.edit')} ${date.label}`}
                        onClick={() => {
                          setDraftError(null);
                          setEditing({
                            id: date.id,
                            revision: date.revision,
                            draft: draftOf(date),
                          });
                        }}
                      >
                        {t('people.dates.edit')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        className="text-danger-ink"
                        aria-label={t('people.dates.deleteAlt', { label: date.label })}
                        loading={removeDate.isPending}
                        onClick={() => {
                          deleteDate(date);
                        }}
                      >
                        {t('people.dates.delete')}
                      </Button>
                    </div>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}

        <form
          className="grid gap-3"
          aria-label={t('people.dates.addTitle')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submitDraft();
          }}
        >
          <h3 className="text-md font-medium text-ink">{t('people.dates.addTitle')}</h3>
          <DateFields draft={draft} onChange={setDraft} />
          <div className="flex flex-wrap gap-2">
            <Button type="submit" size="sm" loading={addDate.isPending}>
              {t('people.dates.add')}
            </Button>
          </div>
          {draftError === null ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {draftError}
            </p>
          )}
          {draft.month === '2' && draft.day === '29' ? (
            <p className="text-sm text-ink-3">{t('people.dates.leapHint')}</p>
          ) : null}
        </form>
      </Card>
    </div>
  );
}
