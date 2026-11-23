import type { TravelReservation } from '@cupula/contracts';
import { isPdfMime } from '@cupula/editor';
import { useT } from '@cupula/i18n/react';
import { Button, IconButton, Input, useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Paperclip, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { API_PREFIX } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useRemoveTravelReservationFile,
  useUploadTravelReservationFile,
} from '../../api/travel-hooks.ts';

export const RESERVATION_MAX_FILE_BYTES = 50 * 1024 * 1024;

async function undoReservationFileDelete(fileId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_reservation_file' &&
      item.entityId === fileId &&
      item.action === 'delete' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

function formatSize(size: number): string {
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1).replace('.', ',')} MB`;
}

export interface ReservationAttachmentProps {
  readonly tripId: string;
  readonly reservation: TravelReservation;
  readonly canEdit: boolean;
}

export function ReservationAttachment({
  tripId,
  reservation,
  canEdit,
}: ReservationAttachmentProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const upload = useUploadTravelReservationFile();
  const remove = useRemoveTravelReservationFile();
  const [fileError, setFileError] = useState<string | null>(null);
  const atLimit = reservation.files.length >= 5;
  const [removed, setRemoved] = useState<{ fileId: string; name: string } | null>(null);

  const uploadFile = (file: File) => {
    if (file.size > RESERVATION_MAX_FILE_BYTES) {
      setFileError(t('travel.reservation.fileTooBig'));
      return;
    }
    setFileError(null);
    upload.mutate(
      { tripId, reservationId: reservation.id, file },
      {
        onSuccess: () => {
          setRemoved(null);
          toast({ tone: 'success', title: t('travel.reservation.fileUploaded') });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.uploadFailed'));
        },
      },
    );
  };

  const removeFile = (fileId: string, name: string) => {
    remove.mutate(
      { tripId, reservationId: reservation.id, fileId },
      {
        onSuccess: () => {
          setRemoved({ fileId, name });
          toast({
            tone: 'neutral',
            title: t('travel.reservation.fileRemoved'),
            description: name,
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.reservation.removeFileFailed'));
        },
      },
    );
  };

  const undoRemoval = () => {
    void (async () => {
      try {
        const undone = await undoReservationFileDelete(removed?.fileId ?? '');
        if (!undone) {
          toast({ tone: 'danger', title: t('travel.reservation.undoFailed') });
          return;
        }
        setRemoved(null);
        await client.invalidateQueries({ queryKey: travelKeys.reservations(tripId) });
        await client.invalidateQueries({ queryKey: travelKeys.detail(tripId) });
        toast({ tone: 'success', title: t('travel.reservation.fileRestored') });
      } catch (error) {
        notifyError(error, t('travel.reservation.undoFailed'));
      }
    })();
  };

  return (
    <section aria-label={t('travel.reservation.attachments')} className="grid gap-2">
      <h3 className="font-display text-lg leading-snug font-medium text-ink">
        {t('travel.reservation.attachments')}
      </h3>
      {reservation.files.length === 0 ? (
        <p className="text-sm text-ink-3">{t('travel.reservation.noAttachments')}</p>
      ) : (
        <ul className="grid gap-1.5">
          {reservation.files.map((file) => {
            const href = `${API_PREFIX}/files/${encodeURIComponent(file.id)}`;
            const pdf = isPdfMime(file.mime);
            return (
              <li
                key={file.id}
                className="grid min-w-0 gap-2 rounded-lg border border-line bg-surface-2 px-3 py-2"
              >
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Paperclip aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                  <a
                    href={href}
                    target="_blank"
                    rel="noreferrer noopener"
                    aria-label={
                      pdf
                        ? t('travel.reservation.downloadFile', { name: file.name })
                        : t('travel.reservation.openFile', { name: file.name })
                    }
                    className="min-w-0 flex-1 truncate text-md text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                  >
                    <bdi>{file.name}</bdi>
                  </a>
                  <span className="text-sm text-ink-3 tabular-nums">{formatSize(file.size)}</span>
                  {canEdit ? (
                    <IconButton
                      size="sm"
                      label={t('travel.reservation.removeFile', { name: file.name })}
                      className="text-danger-ink max-sm:min-h-11 max-sm:min-w-11"
                      disabled={remove.isPending}
                      onClick={() => {
                        removeFile(file.id, file.name);
                      }}
                    >
                      <Trash2 aria-hidden="true" />
                    </IconButton>
                  ) : null}
                </div>
                {pdf ? (
                  <iframe
                    title={t('travel.reservation.pdfPreview', { name: file.name })}
                    src={href}
                    loading="lazy"
                    referrerPolicy="no-referrer"
                    className="h-96 w-full rounded-md border border-line bg-surface-3"
                  />
                ) : null}
              </li>
            );
          })}
        </ul>
      )}

      {removed === null ? null : (
        <div className="flex flex-wrap items-center gap-2 text-sm text-ink-2">
          <span>
            <bdi>{removed.name}</bdi>
          </span>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            onClick={undoRemoval}
          >
            {t('travel.reservation.undoRemoveFile')}
          </Button>
        </div>
      )}

      {canEdit ? (
        <div className="grid gap-2">
          <p className="text-sm text-ink-3">{t('travel.reservation.maxFiles')}</p>
          <div className="flex flex-wrap items-center gap-2">
            <label className="inline-flex">
              <span className="sr-only">{t('travel.reservation.upload')}</span>
              <Input
                type="file"
                className="max-w-full"
                aria-label={t('travel.reservation.upload')}
                disabled={atLimit || upload.isPending}
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = '';
                  if (file !== undefined) uploadFile(file);
                }}
              />
            </label>
            {upload.isPending ? (
              <span className="text-sm text-ink-3">{t('travel.reservation.uploading')}</span>
            ) : null}
          </div>
          {fileError === null ? null : (
            <p role="alert" className="text-sm font-medium text-danger-ink">
              {fileError}
            </p>
          )}
        </div>
      ) : null}
    </section>
  );
}
