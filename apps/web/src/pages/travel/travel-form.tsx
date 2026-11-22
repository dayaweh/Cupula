import {
  travelTripCreateInputSchema,
  travelTripUpdateInputSchema,
  type TravelTripDetail,
  type TravelStopInput,
} from '@cupula/contracts';
import { TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { Plus, X } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { useNavigate } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useFinanceAccounts } from '../../api/finance-hooks.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { useCreateTravelTrip, useUpdateTravelTrip, useTravelTrip } from '../../api/travel-hooks.ts';
import { centsToInput, parseBrl } from '../finance/money-input.ts';
import { TimezoneSelect } from '../calendar/timezone-select.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';

export const NEW_TRIP_SHORTCUT = 'V';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function useNewTripShortcut(onOpen: () => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 'v') return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      onOpen();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled, onOpen]);
}

type FormErrors = Readonly<Record<string, string>>;

interface StopRow {
  readonly key: string;
  readonly city: string;
  readonly country: string;
  readonly startDay: string;
  readonly endDay: string;
}

function issuesToErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FormErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

let stopSequence = 0;

function nextStopKey(): string {
  stopSequence += 1;
  return `stop-${String(stopSequence)}`;
}

function emptyStop(): StopRow {
  return { key: nextStopKey(), city: '', country: '', startDay: '', endDay: '' };
}

export interface TravelFormProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId?: string | null;
  readonly onCreated?: ((trip: TravelTripDetail) => void) | undefined;
}

export function TravelForm({ open, onOpenChange, tripId = null, onCreated }: TravelFormProps) {
  const t = useT();
  const editing = tripId !== null;
  const detail = useTravelTrip(tripId ?? '', open && editing);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:h-dvh max-sm:max-h-[100dvh] max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t('travel.form.editTitle') : t('travel.form.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('travel.form.editDescription') : t('travel.form.createDescription')}
          </DialogDescription>
        </DialogHeader>

        {!open ? null : editing ? (
          detail.isPending ? (
            <LoadingRows label={t('travel.detail.loading')} rows={4} />
          ) : detail.isError ? (
            <LoadError
              title={t('travel.detail.errorTitle')}
              error={detail.error}
              size="sm"
              onRetry={() => {
                void detail.refetch();
              }}
            />
          ) : (
            <TravelFormBody detail={detail.data} onOpenChange={onOpenChange} />
          )
        ) : (
          <TravelFormBody
            onOpenChange={onOpenChange}
            {...(onCreated === undefined ? {} : { onCreated })}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface TravelFormBodyProps {
  readonly detail?: TravelTripDetail;
  readonly onOpenChange: (open: boolean) => void;
  readonly onCreated?: (trip: TravelTripDetail) => void;
}

function TravelFormBody({ detail, onOpenChange, onCreated }: TravelFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const tags = useTags();
  const accounts = useFinanceAccounts();
  const create = useCreateTravelTrip();
  const update = useUpdateTravelTrip();
  const stopsLabelId = useId();
  const pending = create.isPending || update.isPending;

  const [name, setName] = useState(detail?.name ?? '');
  const [cupolaId, setCupolaId] = useState(detail?.cupolaId ?? '');
  const [areaId, setAreaId] = useState(detail?.lifeAreaId ?? '');
  const [tagIds, setTagIds] = useState<readonly string[]>(detail?.tagIds ?? []);
  const [startDay, setStartDay] = useState(detail?.startDay ?? '');
  const [endDay, setEndDay] = useState(detail?.endDay ?? '');
  const [timeZone, setTimeZone] = useState(detail?.timeZone ?? TIME_ZONE);
  const [accountId, setAccountId] = useState(detail?.defaultAccountId ?? '');
  const [budgetText, setBudgetText] = useState(
    detail === undefined || detail.budgetTotalCents === 0
      ? ''
      : centsToInput(detail.budgetTotalCents),
  );
  const [rows, setRows] = useState<readonly StopRow[]>(() =>
    (detail?.stops ?? []).map((stop) => ({
      key: nextStopKey(),
      city: stop.city,
      country: stop.country,
      startDay: stop.startDay,
      endDay: stop.endDay,
    })),
  );
  const [errors, setErrors] = useState<FormErrors>({});

  const sharedCupolas = (cupolas.data?.items ?? []).filter((cupola) => !cupola.isPersonal);
  const accountItems = accounts.data?.items ?? [];

  const toggleTag = (id: string) => {
    setTagIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id],
    );
  };

  const changeRow = (key: string, patch: Partial<StopRow>) => {
    setRows((current) => current.map((row) => (row.key === key ? { ...row, ...patch } : row)));
  };

  const removeRow = (key: string) => {
    setRows((current) => current.filter((row) => row.key !== key));
  };

  const submit = () => {
    const budget = budgetText.trim() === '' ? 0 : parseBrl(budgetText, { allowZero: true });
    if (budget === null) {
      setErrors({ budgetTotalCents: t('travel.form.budgetInvalid') });
      return;
    }
    const stops: TravelStopInput[] = rows
      .filter(
        (row) =>
          row.city.trim() !== '' ||
          row.country.trim() !== '' ||
          row.startDay !== '' ||
          row.endDay !== '',
      )
      .map((row) => ({
        city: row.city,
        country: row.country,
        startDay: row.startDay,
        endDay: row.endDay,
      }));
    const base = {
      name,
      cupolaId: cupolaId === '' ? null : cupolaId,
      lifeAreaId: areaId === '' ? null : areaId,
      tagIds: [...tagIds],
      startDay: startDay === '' ? null : startDay,
      endDay: endDay === '' ? null : endDay,
      timeZone,
      defaultAccountId: accountId === '' ? null : accountId,
      budgetTotalCents: budget,
      stops,
    };

    if (detail === undefined) {
      const parsed = travelTripCreateInputSchema.safeParse(base);
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      create.mutate(parsed.data, {
        onSuccess: (trip) => {
          toast({ tone: 'success', title: t('travel.form.created'), description: trip.name });
          if (onCreated === undefined) onOpenChange(false);
          else onCreated(trip);
        },
        onError: (error) => {
          notifyError(error, t('travel.form.createFailed'));
        },
      });
      return;
    }

    const parsed = travelTripUpdateInputSchema.safeParse({
      ...base,
      baseRevision: detail.revision,
    });
    if (!parsed.success) {
      setErrors(issuesToErrors(parsed.error.issues));
      return;
    }
    setErrors({});
    update.mutate(
      { id: detail.id, input: parsed.data },
      {
        onSuccess: (trip) => {
          toast({ tone: 'success', title: t('travel.form.updated'), description: trip.name });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('travel.form.saveFailed'));
        },
      },
    );
  };

  return (
    <form
      className="grid gap-5"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <section className="grid gap-3" aria-labelledby="travel-form-trip">
        <h3 id="travel-form-trip" className="font-display text-lg text-ink">
          {t('travel.form.sectionTrip')}
        </h3>
        <Field label={t('travel.form.name')} error={errors['name']} required>
          <Input
            value={name}
            maxLength={120}
            placeholder={t('travel.form.namePlaceholder')}
            onChange={(event) => {
              setName(event.target.value);
            }}
          />
        </Field>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('travel.form.startDay')}
            error={errors['startDay']}
            help={t('travel.form.datesHelp')}
          >
            <Input
              type="date"
              value={startDay}
              onChange={(event) => {
                setStartDay(event.target.value);
              }}
            />
          </Field>
          <Field label={t('travel.form.endDay')} error={errors['endDay']}>
            <Input
              type="date"
              value={endDay}
              onChange={(event) => {
                setEndDay(event.target.value);
              }}
            />
          </Field>
        </div>
        <TimezoneSelect
          value={timeZone}
          onChange={setTimeZone}
          systemTimeZone={TIME_ZONE}
          label={t('travel.form.timeZone')}
        />
      </section>

      <section className="grid gap-3" aria-labelledby={stopsLabelId}>
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h3 id={stopsLabelId} className="font-display text-lg text-ink">
            {t('travel.form.sectionStops')}
          </h3>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            onClick={() => {
              setRows((current) => [...current, emptyStop()]);
            }}
          >
            {t('travel.form.addStop')}
          </Button>
        </div>
        <p className="text-sm text-ink-3">{t('travel.form.stopsHelp')}</p>
        {errors['stops'] === undefined ? null : (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {errors['stops']}
          </p>
        )}
        {rows.length === 0 ? null : (
          <ol className="grid gap-3">
            {rows.map((row, index) => (
              <li key={row.key}>
                <fieldset
                  aria-label={t('travel.form.stopTitle', { index: index + 1 })}
                  className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3"
                >
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Field label={t('travel.form.stopCity')}>
                      <Input
                        value={row.city}
                        onChange={(event) => {
                          changeRow(row.key, { city: event.target.value });
                        }}
                      />
                    </Field>
                    <Field label={t('travel.form.stopCountry')}>
                      <Input
                        value={row.country}
                        onChange={(event) => {
                          changeRow(row.key, { country: event.target.value });
                        }}
                      />
                    </Field>
                    <Field label={t('travel.form.stopStart')}>
                      <Input
                        type="date"
                        value={row.startDay}
                        onChange={(event) => {
                          changeRow(row.key, { startDay: event.target.value });
                        }}
                      />
                    </Field>
                    <Field label={t('travel.form.stopEnd')}>
                      <Input
                        type="date"
                        value={row.endDay}
                        onChange={(event) => {
                          changeRow(row.key, { endDay: event.target.value });
                        }}
                      />
                    </Field>
                  </div>
                  <div>
                    <IconButton
                      label={`${t('travel.form.removeStop')} ${String(index + 1)}`}
                      size="sm"
                      onClick={() => {
                        removeRow(row.key);
                      }}
                    >
                      <X aria-hidden="true" />
                    </IconButton>
                  </div>
                </fieldset>
              </li>
            ))}
          </ol>
        )}
      </section>

      <section className="grid gap-3" aria-labelledby="travel-form-org">
        <h3 id="travel-form-org" className="font-display text-lg text-ink">
          {t('travel.form.sectionOrg')}
        </h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label={t('travel.form.cupola')}>
            <Select
              value={cupolaId}
              onChange={(event) => {
                setCupolaId(event.target.value);
              }}
            >
              <option value="">{t('travel.form.personal')}</option>
              {sharedCupolas.map((cupola) => (
                <option key={cupola.id} value={cupola.id}>
                  {cupola.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('travel.form.area')}>
            <Select
              value={areaId}
              onChange={(event) => {
                setAreaId(event.target.value);
              }}
            >
              <option value="">{t('travel.form.noArea')}</option>
              {(areas.data?.items ?? []).map((area) => (
                <option key={area.id} value={area.id}>
                  {area.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('travel.form.account')}>
            <Select
              value={accountId}
              onChange={(event) => {
                setAccountId(event.target.value);
              }}
            >
              <option value="">{t('travel.form.noAccount')}</option>
              {accountItems.map((account) => (
                <option key={account.id} value={account.id}>
                  {account.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field
            label={t('travel.form.budget')}
            help={t('travel.form.budgetHelp')}
            error={errors['budgetTotalCents']}
          >
            <Input
              inputMode="decimal"
              value={budgetText}
              onChange={(event) => {
                setBudgetText(event.target.value);
              }}
            />
          </Field>
        </div>

        <fieldset className="grid gap-2">
          <legend className="text-md font-medium text-ink">{t('travel.form.tags')}</legend>
          {(tags.data?.items ?? []).length === 0 ? (
            <p className="text-sm text-ink-3">{t('travel.form.noTags')}</p>
          ) : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {(tags.data?.items ?? []).map((tag) => (
                <li key={tag.id}>
                  <label className="inline-flex items-center gap-2 text-sm text-ink-2">
                    <Checkbox
                      checked={tagIds.includes(tag.id)}
                      onCheckedChange={() => {
                        toggleTag(tag.id);
                      }}
                    />
                    <bdi>{tag.name}</bdi>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
      </section>

      {errors['form'] === undefined ? null : (
        <p role="alert" className="text-sm font-medium text-danger-ink">
          {errors['form']}
        </p>
      )}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button
          type="button"
          variant="secondary"
          className="max-sm:min-h-11"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" className="max-sm:min-h-11" loading={pending}>
          {detail === undefined ? t('travel.form.submitCreate') : t('travel.form.submitSave')}
        </Button>
      </div>
    </form>
  );
}

export function NewTripPage() {
  const navigate = useNavigate();
  return (
    <div data-area="travel" className="grid gap-5">
      <TravelForm
        open
        onOpenChange={(open) => {
          if (!open) void navigate('/viagens', { replace: true });
        }}
        onCreated={(trip) => {
          void navigate(`/viagens/${trip.id}`, { replace: true });
        }}
      />
    </div>
  );
}
