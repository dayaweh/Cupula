import type {
  PeopleImportPreview,
  PeopleImportPreviewRow,
  PeopleImportRowError,
} from '@cupula/contracts';
import { PEOPLE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { formatBytes, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  useToast,
} from '@cupula/ui';
import { FileUp } from 'lucide-react';
import { useRef, useState, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { describeError, useErrorToast } from '../../api/feedback.ts';
import {
  useCommitPeopleImport,
  usePreviewPeopleImport,
  useUndoPeopleImport,
} from '../../api/people-hooks.ts';

const ERROR_LABEL_KEY = {
  no_name: 'people.transfer.errorNoName',
  invalid_name: 'people.transfer.errorInvalidName',
  too_many_properties: 'people.transfer.errorTooManyProperties',
  invalid_photo: 'people.transfer.errorInvalidPhoto',
  duplicate_property: 'people.transfer.errorDuplicateProperty',
  invalid_value: 'people.transfer.errorInvalidValue',
} as const satisfies Record<PeopleImportRowError, MessageKey>;

const DUPLICATE_LABEL_KEY = {
  email: 'people.transfer.duplicateEmail',
  phone: 'people.transfer.duplicatePhone',
  name: 'people.transfer.duplicateName',
} as const;

const PHOTO_REASON_KEY = {
  not_image: 'people.transfer.photoNotImage',
  not_square: 'people.transfer.photoNotSquare',
  too_large: 'people.transfer.photoTooLarge',
} as const;

type FileProblem = 'missing' | 'too_large' | null;

interface FlowAlert {
  readonly tone: 'danger' | 'warning';
  readonly title: string;
  readonly description?: string;
}

function duplicateLabel(row: PeopleImportPreviewRow, t: Translate): string | null {
  if (row.duplicate === 'none') return null;
  const origin = row.duplicateOf;
  if (origin !== null && 'personId' in origin) {
    return t(DUPLICATE_LABEL_KEY[row.duplicate], { name: origin.name });
  }
  if (origin !== null) {
    return t('people.transfer.duplicateLine', { line: origin.line });
  }
  return t('people.transfer.duplicate');
}

function photoLabel(row: PeopleImportPreviewRow, t: Translate): string | null {
  if (row.photo === 'none') return null;
  if (row.photo === 'kept') return t('people.transfer.photoKept');
  const reason = row.photoReason === null ? '' : t(PHOTO_REASON_KEY[row.photoReason]);
  return t('people.transfer.photoIgnored', { reason });
}

function summaryOf(preview: PeopleImportPreview, t: Translate): string {
  return t('people.transfer.summary', {
    cards: t('people.transfer.cards', { count: preview.totalCards }),
    duplicates: t('people.transfer.duplicates', { count: preview.duplicateCount }),
    errors: t('people.transfer.errors', { count: preview.errorCount }),
    photos: t('people.transfer.photos', { count: preview.ignoredPhotoCount }),
  });
}

export interface PeopleImportDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
}

export function PeopleImportDialog({ open, onOpenChange }: PeopleImportDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const preview = usePreviewPeopleImport();
  const commit = useCommitPeopleImport();
  const undo = useUndoPeopleImport();
  const input = useRef<HTMLInputElement>(null);

  const [step, setStep] = useState<'upload' | 'preview'>('upload');
  const [file, setFile] = useState<File | null>(null);
  const [problem, setProblem] = useState<FileProblem>(null);
  const [previewData, setPreviewData] = useState<PeopleImportPreview | null>(null);
  const [choices, setChoices] = useState<Readonly<Record<number, boolean>>>({});
  const [alert, setAlert] = useState<FlowAlert | null>(null);

  const reset = () => {
    setStep('upload');
    setFile(null);
    setProblem(null);
    setPreviewData(null);
    setChoices({});
    setAlert(null);
  };

  const changeOpen = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const pick = (chosen: File | null) => {
    setAlert(null);
    setFile(chosen);
    setProblem(chosen !== null && chosen.size > PEOPLE_IMPORT_MAX_BYTES ? 'too_large' : null);
  };

  const send = () => {
    if (file === null) {
      setProblem('missing');
      return;
    }
    if (file.size > PEOPLE_IMPORT_MAX_BYTES) {
      setProblem('too_large');
      return;
    }
    setAlert(null);
    void (async () => {
      try {
        const data = await preview.mutateAsync(file);
        setPreviewData(data);
        setChoices(Object.fromEntries(data.rows.map((row) => [row.line, row.include])));
        setStep('preview');
      } catch (error) {
        setAlert({
          tone: 'danger',
          title: t('people.transfer.previewFailed'),
          description: describeError(error, t),
        });
      }
    })();
  };

  const toggle = (line: number, include: boolean) => {
    setChoices((current) => ({ ...current, [line]: include }));
  };

  const rows = previewData?.rows ?? [];
  const selected = rows.filter((row) => row.error === null && choices[row.line] === true).length;

  const confirm = () => {
    if (previewData === null || selected === 0) return;
    setAlert(null);
    void (async () => {
      try {
        const batch = await commit.mutateAsync({
          previewToken: previewData.previewToken,
          rows: rows.map((row) => ({
            line: row.line,
            include: row.error === null && choices[row.line] === true,
          })),
        });
        changeOpen(false);
        toast({
          tone: 'success',
          title: t('people.transfer.imported'),
          description: t('people.transfer.importedDescription', {
            imported: batch.importedCount,
            skipped: batch.skippedCount,
          }),
          action: {
            label: t('people.transfer.undo'),
            altText: t('people.transfer.undoAlt', { fileName: batch.fileName }),
            onClick: () => {
              void undo
                .mutateAsync(batch.id)
                .then(() => {
                  toast({ tone: 'success', title: t('people.transfer.undone') });
                })
                .catch((error: unknown) => {
                  notifyError(error, t('people.transfer.undoBatchFailed'));
                });
            },
          },
        });
      } catch (error) {
        if (isApiError(error) && error.status === 409) {
          setAlert({ tone: 'warning', title: t('people.transfer.previewExpired') });
          return;
        }
        setAlert({
          tone: 'danger',
          title: t('people.transfer.importFailed'),
          description: describeError(error, t),
        });
      }
    })();
  };

  const fileError =
    problem === 'missing'
      ? t('people.transfer.fileRequired')
      : problem === 'too_large'
        ? t('people.transfer.tooLarge')
        : undefined;

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    send();
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:max-h-[100dvh] max-sm:h-dvh max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>{t('people.transfer.importTitle')}</DialogTitle>
          <DialogDescription>{t('people.transfer.importDescription')}</DialogDescription>
        </DialogHeader>

        {alert === null ? null : (
          <div
            role="alert"
            className={
              alert.tone === 'warning'
                ? 'grid gap-1 rounded-lg border border-warning-mid bg-warning-soft p-3 text-sm text-warning-ink'
                : 'grid gap-1 rounded-lg border border-danger-mid bg-danger-soft p-3 text-sm text-danger-ink'
            }
          >
            <p className="font-medium">{alert.title}</p>
            {alert.description === undefined ? null : <p>{alert.description}</p>}
          </div>
        )}

        {step === 'upload' ? (
          <form
            noValidate
            className="grid gap-4"
            aria-label={t('people.transfer.importTitle')}
            onSubmit={submit}
          >
            <div className="grid gap-2 rounded-lg border border-dashed border-line-strong bg-surface-2 px-4 py-5 text-center">
              <FileUp aria-hidden="true" className="mx-auto size-6 text-ink-3" />
              <p className="text-md text-pretty text-ink-2">{t('people.transfer.dropzone')}</p>
              <div className="flex flex-wrap justify-center">
                <Button
                  type="button"
                  variant="secondary"
                  className="max-sm:min-h-11"
                  onClick={() => {
                    input.current?.click();
                  }}
                >
                  {file === null ? t('people.transfer.choose') : t('people.transfer.change')}
                </Button>
              </div>
              <input
                ref={input}
                type="file"
                accept=".vcf,text/vcard,text/x-vcard"
                aria-label={t('people.transfer.file')}
                className="sr-only"
                onChange={(event) => {
                  const chosen = event.target.files?.[0];
                  event.target.value = '';
                  pick(chosen ?? null);
                }}
              />
            </div>

            <p role="status" className="text-sm text-ink-2">
              {file === null ? (
                t('people.transfer.noFile')
              ) : (
                <>
                  <bdi>{file.name}</bdi>
                  <span className="text-ink-3"> · {formatBytes(file.size)}</span>
                </>
              )}
            </p>
            {fileError === undefined ? null : (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {fileError}
              </p>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                className="max-sm:min-h-11"
                onClick={() => {
                  changeOpen(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={preview.isPending} className="max-sm:min-h-11">
                {t('people.transfer.submit')}
              </Button>
            </DialogFooter>
          </form>
        ) : previewData === null ? null : (
          <div className="grid min-w-0 gap-4">
            <p className="text-sm text-ink-3">
              <bdi>{previewData.fileName}</bdi>
            </p>
            <p className="text-md text-ink-2" aria-live="polite">
              {summaryOf(previewData, t)}
            </p>
            <p className="text-sm font-medium text-ink-2" aria-live="polite">
              {t('people.transfer.selectedCount', {
                selected,
                total: previewData.totalCards,
              })}
            </p>

            {rows.length === 0 ? (
              <p className="text-sm text-ink-3">{t('people.transfer.empty')}</p>
            ) : (
              <ul aria-label={t('people.transfer.listLabel')} className="grid gap-2">
                {rows.map((row) => (
                  <ImportRow
                    key={row.line}
                    row={row}
                    include={choices[row.line] === true}
                    onToggle={toggle}
                  />
                ))}
              </ul>
            )}

            <DialogFooter>
              <Button
                type="button"
                variant="secondary"
                className="max-sm:min-h-11"
                onClick={() => {
                  setStep('upload');
                }}
              >
                {t('people.transfer.back')}
              </Button>
              <Button
                type="button"
                loading={commit.isPending}
                disabled={selected === 0}
                className="max-sm:min-h-11"
                onClick={confirm}
              >
                {t('people.transfer.confirm', { count: selected })}
              </Button>
            </DialogFooter>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

interface ImportRowProps {
  readonly row: PeopleImportPreviewRow;
  readonly include: boolean;
  readonly onToggle: (line: number, include: boolean) => void;
}

function ImportRow({ row, include, onToggle }: ImportRowProps) {
  const t = useT();
  const duplicate = duplicateLabel(row, t);
  const photo = photoLabel(row, t);
  const contact = [...row.emails, ...row.phones];

  return (
    <li className="grid gap-2 rounded-lg border border-line bg-surface p-3">
      <div className="flex min-w-0 items-start gap-3">
        {row.error === null ? (
          <div className="grid min-h-11 min-w-11 shrink-0 place-items-center">
            <Checkbox
              aria-label={
                row.duplicate === 'none'
                  ? t('people.transfer.includeLine', { line: row.line })
                  : t('people.transfer.createAnyway', { line: row.line })
              }
              checked={include}
              onCheckedChange={(checked) => {
                onToggle(row.line, checked === true);
              }}
            />
          </div>
        ) : null}
        <div className="grid min-w-0 flex-1 gap-1">
          <p className="flex min-w-0 flex-wrap items-baseline gap-x-2 text-md font-medium text-ink">
            <bdi>
              {row.name === null || row.name.trim() === '' ? t('people.transfer.noName') : row.name}
            </bdi>
            <span className="text-xs font-normal text-ink-3">
              {t('people.transfer.line', { line: row.line })}
            </span>
          </p>
          {contact.length === 0 ? null : (
            <ul className="grid gap-0.5 text-sm text-ink-2">
              {contact.map((value, index) => (
                <li key={`${String(row.line)}-${String(index)}`} className="min-w-0 break-words">
                  <bdi>{value}</bdi>
                </li>
              ))}
            </ul>
          )}
          {row.company === null || row.company.trim() === '' ? null : (
            <p className="text-sm text-ink-3">
              <bdi>{row.company}</bdi>
            </p>
          )}
          <div className="flex flex-wrap gap-1.5">
            {row.error === null ? null : (
              <Badge tone="danger" size="sm">
                {t(ERROR_LABEL_KEY[row.error])}
              </Badge>
            )}
            {duplicate === null ? null : (
              <Badge tone="warning" size="sm">
                <bdi>{duplicate}</bdi>
              </Badge>
            )}
            {photo === null ? null : (
              <Badge tone="neutral" size="sm">
                <bdi>{photo}</bdi>
              </Badge>
            )}
          </div>
        </div>
      </div>
    </li>
  );
}
