import {
  LIMITS,
  personCreateInputSchema,
  personUpdateInputSchema,
  type PersonDateInput,
  type PersonDetail,
} from '@cupula/contracts';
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
  Input,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { useState } from 'react';
import { useCircles } from '../../api/circles-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { createPage, getPage } from '../../api/notes.ts';
import { isPersonConflict } from '../../api/people.ts';
import {
  useCreatePerson,
  useDeletePersonPhoto,
  usePerson,
  useUpdatePerson,
  useUploadPersonPhoto,
} from '../../api/people-hooks.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { PersonPhotoField } from './person-photo.tsx';
import { undoPersonActivity } from './person-undo.ts';
import { monthName } from './people-format.ts';

export interface PersonFormProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly personId?: string | null;
  readonly initialName?: string;
}

export function PersonForm({ open, onOpenChange, personId = null, initialName }: PersonFormProps) {
  const t = useT();
  const editing = personId !== null;
  const detail = usePerson(personId ?? '', open && editing);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:max-h-[100dvh] max-sm:h-dvh max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t('people.form.editTitle') : t('people.form.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('people.form.editDescription') : t('people.form.createDescription')}
          </DialogDescription>
        </DialogHeader>

        {!open ? null : editing ? (
          detail.isPending ? (
            <LoadingRows label={t('people.person.loading')} rows={4} />
          ) : detail.isError ? (
            <LoadError
              title={t('people.person.errorTitle')}
              error={detail.error}
              size="sm"
              onRetry={() => {
                void detail.refetch();
              }}
            />
          ) : (
            <PersonFormBody
              detail={detail.data}
              onOpenChange={onOpenChange}
              onRefresh={() => {
                void detail.refetch();
              }}
            />
          )
        ) : (
          <PersonFormBody
            {...(initialName === undefined ? {} : { initialName })}
            onOpenChange={onOpenChange}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface EmailRow {
  key: string;
  label: string;
  address: string;
}

interface PhoneRow {
  key: string;
  label: string;
  number: string;
}

interface LinkRow {
  key: string;
  label: string;
  url: string;
}

interface DateRow {
  key: string;
  label: string;
  month: string;
  day: string;
  year: string;
  yearly: boolean;
}

type FormErrors = Readonly<Record<string, string>>;

const MONTHS = Array.from({ length: 12 }, (_, index) => index + 1);
const DAYS = Array.from({ length: 31 }, (_, index) => index + 1);

function nullableText(value: string): string | null {
  const trimmed = value.trim();
  return trimmed === '' ? null : trimmed;
}

function issuesToErrors(issues: readonly { path: PropertyKey[]; message: string }[]): FormErrors {
  const errors: Record<string, string> = {};
  for (const issue of issues) {
    const key = String(issue.path[0] ?? 'form');
    if (errors[key] === undefined) errors[key] = issue.message;
  }
  return errors;
}

interface PersonFormBodyProps {
  readonly detail?: PersonDetail;
  readonly initialName?: string;
  readonly onOpenChange: (open: boolean) => void;
  readonly onRefresh?: () => void;
}

function PersonFormBody({ detail, initialName, onOpenChange, onRefresh }: PersonFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const circlesQuery = useCircles();
  const tagsQuery = useTags();
  const areasQuery = useLifeAreas();
  const create = useCreatePerson();
  const update = useUpdatePerson();
  const uploadPhoto = useUploadPersonPhoto();
  const removePhoto = useDeletePersonPhoto();
  const [photoFile, setPhotoFile] = useState<File | null>(null);
  const [photoFileId, setPhotoFileId] = useState<string | null>(detail?.photoFileId ?? null);
  const [photoUndoId, setPhotoUndoId] = useState<string | null>(null);
  const [photoError, setPhotoError] = useState<string | undefined>(undefined);

  const [name, setName] = useState(detail?.name ?? initialName ?? '');
  const [nickname, setNickname] = useState(detail?.nickname ?? '');
  const [company, setCompany] = useState(detail?.company ?? '');
  const [role, setRole] = useState(detail?.role ?? '');
  const [metWhere, setMetWhere] = useState(detail?.metWhere ?? '');
  const [birthMonth, setBirthMonth] = useState(
    detail?.birthday === null || detail?.birthday === undefined
      ? ''
      : String(detail.birthday.month),
  );
  const [birthDay, setBirthDay] = useState(
    detail?.birthday === null || detail?.birthday === undefined ? '' : String(detail.birthday.day),
  );
  const [birthYear, setBirthYear] = useState(
    detail?.birthday?.year === null || detail?.birthday?.year === undefined
      ? ''
      : String(detail.birthday.year),
  );
  const [remindDays, setRemindDays] = useState(String(detail?.remindDaysBefore ?? 3));
  const [cadence, setCadence] = useState(
    detail?.contactEveryDays === null || detail?.contactEveryDays === undefined
      ? ''
      : String(detail.contactEveryDays),
  );
  const [areaId, setAreaId] = useState(detail?.lifeAreaId ?? '');
  const [tagIds, setTagIds] = useState<readonly string[]>(detail?.tagIds ?? []);
  const [circleIds, setCircleIds] = useState<readonly string[]>(
    detail?.circles.map((circle) => circle.id) ?? [],
  );
  const [pageId, setPageId] = useState(detail?.page?.id ?? '');
  const [pageTitle, setPageTitle] = useState<string | null>(detail?.page?.title ?? null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [conflict, setConflict] = useState(false);
  const keyOf = () => crypto.randomUUID();

  const [emails, setEmails] = useState<EmailRow[]>(
    (detail?.emails ?? []).map((email) => ({
      key: keyOf(),
      label: email.label,
      address: email.address,
    })),
  );
  const [phones, setPhones] = useState<PhoneRow[]>(
    (detail?.phones ?? []).map((phone) => ({
      key: keyOf(),
      label: phone.label,
      number: phone.number,
    })),
  );
  const [links, setLinks] = useState<LinkRow[]>(
    (detail?.links ?? []).map((link) => ({ key: keyOf(), label: link.label, url: link.url })),
  );
  const [dates, setDates] = useState<DateRow[]>(
    (detail?.dates ?? []).map((date) => ({
      key: keyOf(),
      label: date.label,
      month: String(date.month),
      day: String(date.day),
      year: date.year === null ? '' : String(date.year),
      yearly: date.yearly,
    })),
  );

  const pending =
    create.isPending || update.isPending || uploadPhoto.isPending || removePhoto.isPending;
  const areaItems = areasQuery.data?.items ?? [];
  const tagItems = tagsQuery.data?.items ?? [];
  const circleItems = circlesQuery.data?.items ?? [];

  const toggle = (
    values: readonly string[],
    id: string,
    setter: (next: readonly string[]) => void,
  ) => {
    setter(values.includes(id) ? values.filter((value) => value !== id) : [...values, id]);
  };

  const toggleTag = (id: string) => {
    toggle(tagIds, id, setTagIds);
  };
  const toggleCircle = (id: string) => {
    toggle(circleIds, id, setCircleIds);
  };

  const buildEmails = () =>
    emails
      .filter((row) => row.label.trim() !== '' || row.address.trim() !== '')
      .map((row) => ({ label: row.label.trim(), address: row.address.trim() }));

  const buildPhones = () =>
    phones
      .filter((row) => row.label.trim() !== '' || row.number.trim() !== '')
      .map((row) => ({ label: row.label.trim(), number: row.number.trim() }));

  const buildLinks = () =>
    links
      .filter((row) => row.label.trim() !== '' || row.url.trim() !== '')
      .map((row) => ({ label: row.label.trim(), url: row.url.trim() }));

  const buildDates = (): PersonDateInput[] =>
    dates
      .filter((row) => row.label.trim() !== '' || row.month !== '' || row.day !== '')
      .map((row) => ({
        label: row.label.trim(),
        month: Number(row.month),
        day: Number(row.day),
        ...(row.year.trim() === '' ? {} : { year: Number(row.year) }),
        yearly: row.yearly,
      }));

  const birthday =
    birthMonth === '' && birthDay === '' && birthYear === ''
      ? null
      : {
          month: Number(birthMonth),
          day: Number(birthDay),
          ...(birthYear === '' ? {} : { year: Number(birthYear) }),
        };

  const datesChanged = () => {
    if (detail === undefined) return true;
    const current = buildDates();
    if (current.length !== detail.dates.length) return true;
    return current.some((date, index) => {
      const original = detail.dates[index];
      if (original === undefined) return true;
      return (
        date.label !== original.label ||
        date.month !== original.month ||
        date.day !== original.day ||
        (date.year ?? null) !== original.year ||
        date.yearly !== original.yearly
      );
    });
  };

  const common = () => ({
    name: name.trim(),
    nickname: nullableText(nickname),
    company: nullableText(company),
    role: nullableText(role),
    metWhere: nullableText(metWhere),
    birthday,
    emails: buildEmails(),
    phones: buildPhones(),
    links: buildLinks(),
    ...(datesChanged() ? { dates: buildDates() } : {}),
    circleIds: [...circleIds],
    tagIds: [...tagIds],
    lifeAreaId: areaId === '' ? null : areaId,
    pageId: pageId === '' ? null : pageId,
    ...(remindDays.trim() === '' ? {} : { remindDaysBefore: Number(remindDays) }),
    contactEveryDays: cadence.trim() === '' ? null : Number(cadence),
  });

  const pickPhoto = (file: File) => {
    setPhotoError(undefined);
    setPhotoUndoId(null);
    if (detail === undefined) {
      setPhotoFile(file);
      return;
    }
    uploadPhoto.mutate(
      { id: detail.id, file, baseRevision: detail.revision },
      {
        onSuccess: (person) => {
          setPhotoFileId(person.photoFileId);
          toast({ tone: 'success', title: t('people.photo.uploaded') });
        },
        onError: (error) => {
          const message = t('people.photo.uploadFailed');
          setPhotoError(message);
          notifyError(error, message);
        },
      },
    );
  };

  const removeCurrentPhoto = () => {
    setPhotoError(undefined);
    if (detail === undefined) {
      setPhotoFile(null);
      setPhotoFileId(null);
      return;
    }
    const previousId = photoFileId;
    removePhoto.mutate(
      { id: detail.id, baseRevision: detail.revision },
      {
        onSuccess: () => {
          setPhotoFileId(null);
          setPhotoUndoId(previousId);
          toast({ tone: 'success', title: t('people.photo.removed') });
        },
        onError: (error) => {
          const message = t('people.photo.removeFailed');
          setPhotoError(message);
          notifyError(error, message);
        },
      },
    );
  };

  const undoPhotoRemoval = () => {
    if (detail === undefined || photoUndoId === null) return;
    void (async () => {
      try {
        const restored = await undoPersonActivity(['person_photo'], detail.id);
        if (!restored) {
          toast({ tone: 'danger', title: t('people.person.undoFailed') });
          return;
        }
        setPhotoFileId(photoUndoId);
        setPhotoUndoId(null);
        onRefresh?.();
        toast({ tone: 'success', title: t('people.person.undone') });
      } catch (error) {
        notifyError(error, t('people.person.undoFailed'));
      }
    })();
  };

  const submit = () => {
    setConflict(false);
    const input = common();
    if (detail === undefined) {
      if (emails.length > LIMITS.personEmails) {
        setErrors({ emails: t('people.form.tooManyEmails') });
        return;
      }
      if (phones.length > LIMITS.personPhones) {
        setErrors({ phones: t('people.form.tooManyPhones') });
        return;
      }
      if (links.length > LIMITS.personLinks) {
        setErrors({ links: t('people.form.tooManyLinks') });
        return;
      }
      if (dates.length > LIMITS.personDates) {
        setErrors({ dates: t('people.form.tooManyDates') });
        return;
      }
      const parsed = personCreateInputSchema.safeParse(input);
      if (!parsed.success) {
        setErrors(issuesToErrors(parsed.error.issues));
        return;
      }
      setErrors({});
      create.mutate(parsed.data, {
        onSuccess: (created) => {
          if (photoFile === null) {
            toast({ tone: 'success', title: t('people.form.created') });
            onOpenChange(false);
            return;
          }
          uploadPhoto.mutate(
            { id: created.id, file: photoFile, baseRevision: created.revision },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: t('people.form.created') });
                onOpenChange(false);
              },
              onError: (error) => {
                toast({ tone: 'success', title: t('people.form.created') });
                notifyError(error, t('people.photo.uploadFailed'));
                onOpenChange(false);
              },
            },
          );
        },
        onError: (error) => {
          notifyError(error, t('people.form.createFailed'));
        },
      });
      return;
    }

    const parsed = personUpdateInputSchema.safeParse({
      ...input,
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
        onSuccess: () => {
          toast({ tone: 'success', title: t('people.form.saved') });
          onOpenChange(false);
        },
        onError: (error) => {
          if (isPersonConflict(error)) {
            setConflict(true);
            return;
          }
          notifyError(error, t('people.form.saveFailed'));
        },
      },
    );
  };

  const chooseNote = (target: NoteTarget) => {
    setPickerOpen(false);
    void (async () => {
      try {
        const page = await getPage(target.id);
        if (page.cupolaId !== null) {
          setNoteError(t('people.form.createFailed'));
          return;
        }
        setNoteError(null);
        setPageId(page.id);
        setPageTitle(page.title);
      } catch (error) {
        notifyError(error, t('people.form.saveFailed'));
      }
    })();
  };

  const createNote = () => {
    void (async () => {
      try {
        const page = await createPage({ title: name.trim() === '' ? 'Pessoa' : name.trim() });
        setPageId(page.id);
        setPageTitle(page.title);
        setNoteError(null);
      } catch (error) {
        notifyError(error, t('people.overview.createNoteFailed'));
      }
    })();
  };

  return (
    <form
      className="grid gap-6"
      noValidate
      aria-label={detail === undefined ? t('people.form.createTitle') : t('people.form.editTitle')}
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      {conflict ? (
        <div
          role="alert"
          className="grid gap-2 rounded-lg border border-warning-mid bg-warning-soft p-3"
        >
          <p className="text-md font-medium text-warning-ink">{t('people.form.conflictTitle')}</p>
          <p className="text-sm text-ink-2">{t('people.form.conflictDescription')}</p>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => {
                setConflict(false);
                onRefresh?.();
                onOpenChange(false);
              }}
            >
              {t('people.form.conflictReload')}
            </Button>
          </div>
        </div>
      ) : null}

      {Object.keys(errors).length === 0 ? null : (
        <p role="alert" className="text-sm font-medium text-danger-ink">
          {t('people.form.invalid')}
        </p>
      )}

      <section className="grid gap-3" aria-labelledby="person-form-identity">
        <h3 id="person-form-identity" className="font-display text-lg text-ink">
          {t('people.form.sectionIdentity')}
        </h3>
        <PersonPhotoField
          name={name.trim() === '' ? 'Pessoa' : name.trim()}
          photoFileId={photoFileId}
          busy={uploadPhoto.isPending || removePhoto.isPending}
          error={photoError}
          onPick={pickPhoto}
          onRemove={removeCurrentPhoto}
          onUndo={detail !== undefined && photoUndoId !== null ? undoPhotoRemoval : undefined}
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <Field
            label={t('people.form.name')}
            required
            error={errors['name']}
            className="sm:col-span-2"
          >
            <Input
              value={name}
              autoFocus
              maxLength={LIMITS.peopleName}
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.form.nickname')} error={errors['nickname']}>
            <Input
              value={nickname}
              maxLength={LIMITS.peopleNickname}
              onChange={(event) => {
                setNickname(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.form.company')} error={errors['company']}>
            <Input
              value={company}
              maxLength={LIMITS.peopleCompany}
              onChange={(event) => {
                setCompany(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.form.role')} error={errors['role']}>
            <Input
              value={role}
              maxLength={LIMITS.peopleRole}
              onChange={(event) => {
                setRole(event.target.value);
              }}
            />
          </Field>
          <Field
            label={t('people.form.metWhere')}
            error={errors['metWhere']}
            className="sm:col-span-2"
          >
            <Textarea
              value={metWhere}
              maxLength={LIMITS.peopleMetWhere}
              size="sm"
              onChange={(event) => {
                setMetWhere(event.target.value);
              }}
            />
          </Field>
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="person-form-contact">
        <h3 id="person-form-contact" className="font-display text-lg text-ink">
          {t('people.form.sectionContact')}
        </h3>

        <div className="grid gap-2">
          <p className="text-md font-medium text-ink">{t('people.form.emails')}</p>
          <ul className="grid gap-2">
            {emails.map((row, index) => (
              <li key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <Field label={t('people.form.emailLabel')}>
                  <Input
                    value={row.label}
                    maxLength={LIMITS.personContactLabel}
                    onChange={(event) => {
                      setEmails((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, label: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Field label={t('people.form.emailAddress')}>
                  <Input
                    type="email"
                    value={row.address}
                    maxLength={LIMITS.personEmail}
                    onChange={(event) => {
                      setEmails((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, address: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  className="max-sm:min-h-11"
                  aria-label={t('people.form.removeEmail', { index: index + 1 })}
                  onClick={() => {
                    setEmails((current) => current.filter((item) => item.key !== row.key));
                  }}
                >
                  {t('common.delete')}
                </Button>
              </li>
            ))}
          </ul>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={emails.length >= LIMITS.personEmails}
              onClick={() => {
                setEmails((current) => [
                  ...current,
                  { key: keyOf(), label: 'Pessoal', address: '' },
                ]);
              }}
            >
              {t('people.form.addEmail')}
            </Button>
          </div>
          {errors['emails'] === undefined ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {errors['emails']}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <p className="text-md font-medium text-ink">{t('people.form.phones')}</p>
          <ul className="grid gap-2">
            {phones.map((row, index) => (
              <li key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <Field label={t('people.form.phoneLabel')}>
                  <Input
                    value={row.label}
                    maxLength={LIMITS.personContactLabel}
                    onChange={(event) => {
                      setPhones((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, label: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Field label={t('people.form.phoneNumber')}>
                  <Input
                    type="tel"
                    value={row.number}
                    maxLength={LIMITS.personPhone}
                    onChange={(event) => {
                      setPhones((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, number: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  className="max-sm:min-h-11"
                  aria-label={t('people.form.removePhone', { index: index + 1 })}
                  onClick={() => {
                    setPhones((current) => current.filter((item) => item.key !== row.key));
                  }}
                >
                  {t('common.delete')}
                </Button>
              </li>
            ))}
          </ul>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={phones.length >= LIMITS.personPhones}
              onClick={() => {
                setPhones((current) => [
                  ...current,
                  { key: keyOf(), label: 'Celular', number: '' },
                ]);
              }}
            >
              {t('people.form.addPhone')}
            </Button>
          </div>
          {errors['phones'] === undefined ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {errors['phones']}
            </p>
          )}
        </div>

        <div className="grid gap-2">
          <p className="text-md font-medium text-ink">{t('people.form.links')}</p>
          <ul className="grid gap-2">
            {links.map((row, index) => (
              <li key={row.key} className="grid items-end gap-2 sm:grid-cols-[1fr_2fr_auto]">
                <Field label={t('people.form.linkLabel')}>
                  <Input
                    value={row.label}
                    maxLength={LIMITS.personContactLabel}
                    onChange={(event) => {
                      setLinks((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, label: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Field label={t('people.form.linkUrl')}>
                  <Input
                    type="url"
                    value={row.url}
                    maxLength={LIMITS.personUrl}
                    onChange={(event) => {
                      setLinks((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, url: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Button
                  type="button"
                  variant="ghost"
                  className="max-sm:min-h-11"
                  aria-label={t('people.form.removeLink', { index: index + 1 })}
                  onClick={() => {
                    setLinks((current) => current.filter((item) => item.key !== row.key));
                  }}
                >
                  {t('common.delete')}
                </Button>
              </li>
            ))}
          </ul>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={links.length >= LIMITS.personLinks}
              onClick={() => {
                setLinks((current) => [...current, { key: keyOf(), label: '', url: '' }]);
              }}
            >
              {t('people.form.addLink')}
            </Button>
          </div>
          {errors['links'] === undefined ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {errors['links']}
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="person-form-dates">
        <h3 id="person-form-dates" className="font-display text-lg text-ink">
          {t('people.form.sectionDates')}
        </h3>
        <div className="grid gap-2 sm:grid-cols-3">
          <Field label={t('people.form.birthdayMonth')} error={errors['birthday']}>
            <Select
              value={birthMonth}
              onChange={(event) => {
                setBirthMonth(event.target.value);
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
          <Field label={t('people.form.birthdayDay')}>
            <Select
              value={birthDay}
              onChange={(event) => {
                setBirthDay(event.target.value);
              }}
            >
              <option value="">—</option>
              {DAYS.map((day) => (
                <option key={day} value={day}>
                  {day}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('people.form.birthdayYear')}>
            <Input
              type="number"
              inputMode="numeric"
              value={birthYear}
              min={LIMITS.peopleBirthYearMin}
              max={LIMITS.peopleBirthYearMax}
              onChange={(event) => {
                setBirthYear(event.target.value);
              }}
            />
          </Field>
        </div>
        {birthMonth === '2' && birthDay === '29' ? (
          <p className="text-sm text-ink-3">{t('people.dates.leapHint')}</p>
        ) : null}
        <Field label={t('people.form.remindDays')} error={errors['remindDaysBefore']}>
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

        <div className="grid gap-2">
          <p className="text-md font-medium text-ink">{t('people.form.customDates')}</p>
          <ul className="grid gap-2">
            {dates.map((row, index) => (
              <li
                key={row.key}
                className="grid items-end gap-2 sm:grid-cols-[1.4fr_1fr_0.7fr_0.7fr_auto]"
              >
                <Field label={t('people.form.dateLabel')}>
                  <Input
                    value={row.label}
                    maxLength={LIMITS.personDateLabel}
                    onChange={(event) => {
                      setDates((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, label: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Field label={t('people.dates.month')}>
                  <Select
                    value={row.month}
                    onChange={(event) => {
                      setDates((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, month: event.target.value } : item,
                        ),
                      );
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
                    value={row.day}
                    onChange={(event) => {
                      setDates((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, day: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <Field label={t('people.dates.yearOptional')}>
                  <Input
                    type="number"
                    inputMode="numeric"
                    min={LIMITS.peopleBirthYearMin}
                    max={LIMITS.peopleBirthYearMax}
                    value={row.year}
                    onChange={(event) => {
                      setDates((current) =>
                        current.map((item) =>
                          item.key === row.key ? { ...item, year: event.target.value } : item,
                        ),
                      );
                    }}
                  />
                </Field>
                <div className="flex items-center gap-2 pb-1">
                  <label className="inline-flex items-center gap-1.5 text-sm text-ink-2">
                    <Checkbox
                      checked={row.yearly}
                      onCheckedChange={(checked) => {
                        setDates((current) =>
                          current.map((item) =>
                            item.key === row.key ? { ...item, yearly: checked === true } : item,
                          ),
                        );
                      }}
                    />
                    {t('people.dates.yearly')}
                  </label>
                  <Button
                    type="button"
                    variant="ghost"
                    aria-label={t('people.form.removeDate', { index: index + 1 })}
                    onClick={() => {
                      setDates((current) => current.filter((item) => item.key !== row.key));
                    }}
                  >
                    {t('common.delete')}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              disabled={dates.length >= LIMITS.personDates}
              onClick={() => {
                setDates((current) => [
                  ...current,
                  { key: keyOf(), label: '', month: '', day: '', year: '', yearly: true },
                ]);
              }}
            >
              {t('people.form.addDate')}
            </Button>
          </div>
          {errors['dates'] === undefined ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {errors['dates']}
            </p>
          )}
        </div>
      </section>

      <section className="grid gap-3" aria-labelledby="person-form-organization">
        <h3 id="person-form-organization" className="font-display text-lg text-ink">
          {t('people.form.sectionOrganization')}
        </h3>
        <Field label={t('people.form.area')} error={errors['lifeAreaId']}>
          <Select
            value={areaId}
            onChange={(event) => {
              setAreaId(event.target.value);
            }}
          >
            <option value="">{t('people.form.noArea')}</option>
            {areaItems.map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label={t('people.form.cadence')} help={t('people.form.cadenceHint')}>
          <Input
            type="number"
            inputMode="numeric"
            min={LIMITS.personContactEveryDaysMin}
            max={LIMITS.personContactEveryDaysMax}
            value={cadence}
            onChange={(event) => {
              setCadence(event.target.value);
            }}
          />
        </Field>
        {errors['contactEveryDays'] === undefined ? null : (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {errors['contactEveryDays']}
          </p>
        )}

        <fieldset className="grid gap-2">
          <legend className="text-md font-medium text-ink">{t('people.form.circles')}</legend>
          {circleItems.length === 0 ? (
            <p className="text-sm text-ink-3">{t('people.form.noCircles')}</p>
          ) : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {circleItems.map((circle) => (
                <li key={circle.id}>
                  <label className="inline-flex items-center gap-2 text-sm text-ink-2">
                    <Checkbox
                      checked={circleIds.includes(circle.id)}
                      onCheckedChange={() => {
                        toggleCircle(circle.id);
                      }}
                    />
                    <bdi>{circle.name}</bdi>
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>

        <fieldset className="grid gap-2">
          <legend className="text-md font-medium text-ink">{t('people.form.tags')}</legend>
          {tagItems.length === 0 ? (
            <p className="text-sm text-ink-3">{t('people.form.noTags')}</p>
          ) : (
            <ul className="grid gap-1.5 sm:grid-cols-2">
              {tagItems.map((tag) => (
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

      <section className="grid gap-3" aria-labelledby="person-form-note">
        <h3 id="person-form-note" className="font-display text-lg text-ink">
          {t('people.form.sectionNote')}
        </h3>
        <p className="text-sm text-ink-2">
          {pageId === '' ? (
            t('people.form.noteEmpty')
          ) : (
            <bdi>{pageTitle ?? t('people.overview.linked')}</bdi>
          )}
        </p>
        <div className="flex flex-wrap gap-2">
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={() => {
              setPickerOpen(true);
            }}
          >
            {t('people.form.notePick')}
          </Button>
          {pageId === '' ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              onClick={createNote}
            >
              {t('people.form.noteCreate')}
            </Button>
          ) : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              onClick={() => {
                setPageId('');
                setPageTitle(null);
              }}
            >
              {t('people.form.noteRemove')}
            </Button>
          )}
        </div>
        {noteError === null ? null : (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {noteError}
          </p>
        )}
      </section>

      <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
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
        <Button type="submit" loading={pending} className="max-sm:min-h-11">
          {detail === undefined ? t('people.form.create') : t('people.form.save')}
        </Button>
      </div>

      {pickerOpen ? (
        <NotePickerDialog
          onOpenChange={setPickerOpen}
          onSelect={(target) => {
            chooseNote(target);
          }}
        />
      ) : null}
    </form>
  );
}
