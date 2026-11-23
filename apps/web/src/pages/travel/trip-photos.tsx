import type { TravelPhoto, TravelTripDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  EmptyState,
  Input,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ChevronLeft, ChevronRight, ImagePlus, MoreHorizontal, Pencil, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { API_PREFIX } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { listActivity, undoActivity } from '../../api/resources.ts';
import {
  travelKeys,
  useRemoveTravelPhoto,
  useSetTravelTripCover,
  useTravelPhotos,
  useTravelTrip,
  useUpdateTravelPhoto,
  useUploadTravelPhoto,
} from '../../api/travel-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

const MAX_BYTES = 10 * 1024 * 1024;
const MAX_SIDE = 2_560;
const MAX_PHOTOS = 200;
const ACCEPTED = ['image/png', 'image/jpeg', 'image/webp'] as const;

export type PhotoResizer = (file: File) => Promise<File>;

async function loadImage(file: File): Promise<ImageBitmap | HTMLImageElement> {
  if (typeof createImageBitmap === 'function') return createImageBitmap(file);
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const image = new Image();
    image.onload = () => {
      URL.revokeObjectURL(url);
      resolve(image);
    };
    image.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image_unreadable'));
    };
    image.src = url;
  });
}

function jpegName(name: string): string {
  const base = name.replace(/\.[^.]+$/, '');
  return `${base}.jpg`;
}

export const defaultPhotoResizer: PhotoResizer = async (file) => {
  const image = await loadImage(file);
  const scale = Math.min(1, MAX_SIDE / Math.max(image.width, image.height));
  if (scale === 1) return file;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(image.width * scale);
  canvas.height = Math.round(image.height * scale);
  const context = canvas.getContext('2d');
  if (context === null) return file;
  context.drawImage(image, 0, 0, canvas.width, canvas.height);
  const blob = await new Promise<Blob | null>((resolve) => {
    canvas.toBlob(resolve, 'image/jpeg', 0.9);
  });
  if (blob === null) return file;
  return new File([blob], jpegName(file.name), { type: 'image/jpeg' });
};

export function photoSrc(fileId: string): string {
  return `${API_PREFIX}/files/${encodeURIComponent(fileId)}`;
}

async function undoPhotoDelete(photoId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_photo' &&
      item.entityId === photoId &&
      item.action === 'delete' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

async function undoCoverChange(tripId: string): Promise<boolean> {
  const page = await listActivity(undefined, 50);
  const entry = page.items.find(
    (item) =>
      item.entityType === 'travel_cover' &&
      item.entityId === tripId &&
      item.action === 'update' &&
      item.undoneAt === null,
  );
  if (entry === undefined) return false;
  await undoActivity(entry.id);
  return true;
}

interface PhotoDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly tripId: string;
  readonly photo: TravelPhoto;
}

function EditPhotoDialog({ open, onOpenChange, tripId, photo }: PhotoDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateTravelPhoto();
  const [caption, setCaption] = useState(photo.caption ?? '');
  const [takenDay, setTakenDay] = useState(photo.takenDay ?? '');

  const submit = () => {
    update.mutate(
      {
        tripId,
        photoId: photo.id,
        input: {
          baseRevision: photo.revision,
          caption: caption.trim() === '' ? null : caption.trim(),
          takenDay: takenDay === '' ? null : takenDay,
        },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('travel.globe.photo.saved') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('travel.globe.photo.saveFailed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <DialogHeader>
          <DialogTitle>{t('travel.globe.photo.editTitle')}</DialogTitle>
        </DialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <div className="grid gap-1">
            <label htmlFor="photo-caption" className="text-sm font-medium text-ink">
              {t('travel.globe.photo.caption')}
            </label>
            <Input
              id="photo-caption"
              value={caption}
              maxLength={200}
              placeholder={t('travel.globe.photo.captionPlaceholder')}
              onChange={(event) => {
                setCaption(event.target.value);
              }}
            />
          </div>
          <div className="grid gap-1">
            <label htmlFor="photo-day" className="text-sm font-medium text-ink">
              {t('travel.globe.photo.takenDay')}
            </label>
            <Input
              id="photo-day"
              type="date"
              value={takenDay}
              onChange={(event) => {
                setTakenDay(event.target.value);
              }}
            />
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                onOpenChange(false);
              }}
            >
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={update.isPending}>
              {t('travel.globe.photo.save')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

function PhotoPreview({
  photos,
  initialIndex,
  onClose,
}: {
  readonly photos: readonly TravelPhoto[];
  readonly initialIndex: number;
  readonly onClose: () => void;
}) {
  const t = useT();
  const [index, setIndex] = useState(initialIndex);
  const photo = photos[index];
  if (photo === undefined) return null;
  const move = (offset: -1 | 1) => {
    setIndex((current) => (current + offset + photos.length) % photos.length);
  };
  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        onKeyDown={(event) => {
          if (event.key === 'ArrowLeft') {
            event.preventDefault();
            move(-1);
          } else if (event.key === 'ArrowRight') {
            event.preventDefault();
            move(1);
          }
        }}
      >
        <DialogHeader>
          <DialogTitle>
            {photo.caption ??
              t('travel.globe.photo.alt', { index: index + 1, total: photos.length })}
          </DialogTitle>
        </DialogHeader>
        <img
          src={photoSrc(photo.fileId)}
          alt={
            photo.caption ?? t('travel.globe.photo.alt', { index: index + 1, total: photos.length })
          }
          className="max-h-[70vh] w-full rounded-lg object-contain"
        />
        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            iconStart={<ChevronLeft aria-hidden="true" />}
            onClick={() => {
              move(-1);
            }}
          >
            {t('travel.globe.photo.previous')}
          </Button>
          <Button
            type="button"
            variant="secondary"
            onClick={() => {
              move(1);
            }}
          >
            {t('travel.globe.photo.next')}
            <ChevronRight aria-hidden="true" />
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export interface TripPhotosProps {
  readonly trip: TravelTripDetail;
  readonly resizer?: PhotoResizer | undefined;
}

export function TripPhotos({ trip, resizer = defaultPhotoResizer }: TripPhotosProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const detail = useTravelTrip(trip.id);
  const photos = useTravelPhotos(trip.id);
  const upload = useUploadTravelPhoto();
  const updateCover = useSetTravelTripCover();
  const remove = useRemoveTravelPhoto();
  const [editing, setEditing] = useState<TravelPhoto | null>(null);
  const [deleting, setDeleting] = useState<TravelPhoto | null>(null);
  const [preview, setPreview] = useState<number | null>(null);
  const [uploading, setUploading] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const items = photos.data?.items ?? [];
  const currentTrip = detail.data ?? trip;
  const full = items.length >= MAX_PHOTOS;
  const canEdit = trip.myRole === null || trip.myRole !== 'viewer';
  const canOwn = trip.myRole === null || trip.myRole === 'owner';

  const photoName = (photo: TravelPhoto, index: number) =>
    photo.caption ?? t('travel.globe.photo.alt', { index: index + 1, total: items.length });

  const send = async (files: readonly File[]) => {
    setErrors([]);
    const problems: string[] = [];
    setUploading(true);
    let sent = 0;
    try {
      for (const file of files) {
        if (items.length + sent >= MAX_PHOTOS) {
          problems.push(t('travel.globe.photo.limit'));
          break;
        }
        if (file.size > MAX_BYTES) {
          problems.push(t('travel.globe.photo.tooLarge', { name: file.name }));
          continue;
        }
        if (!ACCEPTED.includes(file.type as (typeof ACCEPTED)[number])) {
          problems.push(t('travel.globe.photo.invalidType', { name: file.name }));
          continue;
        }
        try {
          const reduced = await resizer(file);
          await upload.mutateAsync({ tripId: trip.id, file: reduced });
          sent += 1;
        } catch {
          problems.push(t('travel.globe.photo.resizeFailed', { name: file.name }));
        }
      }
    } finally {
      setUploading(false);
      setErrors(problems);
    }
    if (sent > 0) {
      toast({ tone: 'success', title: t('travel.globe.photo.uploaded', { count: sent }) });
    }
  };

  const setCover = (photo: TravelPhoto) => {
    updateCover.mutate(
      { id: trip.id, input: { photoId: photo.id, baseRevision: currentTrip.revision } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: t('travel.globe.photo.coverSet'),
            action: {
              label: t('travel.globe.photo.undo'),
              altText: t('travel.globe.photo.coverUndoAlt'),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoCoverChange(trip.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.globe.photo.coverUndoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.photos(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.globe.photo.coverUndone') });
                  } catch (error) {
                    notifyError(error, t('travel.globe.photo.coverUndoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.globe.photo.coverFailed'));
        },
      },
    );
  };

  const confirmDelete = () => {
    if (deleting === null) return;
    const photo = deleting;
    const index = items.findIndex((item) => item.id === photo.id);
    remove.mutate(
      { tripId: trip.id, photoId: photo.id },
      {
        onSuccess: () => {
          setDeleting(null);
          toast({
            tone: 'neutral',
            title: t('travel.globe.photo.deleted'),
            description: photoName(photo, index),
            action: {
              label: t('travel.globe.photo.undo'),
              altText: t('travel.globe.photo.undoAlt', { name: photoName(photo, index) }),
              onClick: () => {
                void (async () => {
                  try {
                    const undone = await undoPhotoDelete(photo.id);
                    if (!undone) {
                      toast({ tone: 'danger', title: t('travel.globe.photo.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: travelKeys.photos(trip.id) });
                    await client.invalidateQueries({ queryKey: travelKeys.detail(trip.id) });
                    toast({ tone: 'success', title: t('travel.globe.photo.undone') });
                  } catch (error) {
                    notifyError(error, t('travel.globe.photo.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('travel.globe.photo.deleteFailed'));
        },
      },
    );
  };

  if (photos.isPending) {
    return <LoadingRows label={t('travel.globe.photo.loading')} rows={3} />;
  }

  if (photos.isError) {
    return (
      <LoadError
        title={t('travel.globe.photo.errorTitle')}
        error={photos.error}
        onRetry={() => {
          void photos.refetch();
        }}
      />
    );
  }

  return (
    <section aria-label={t('travel.globe.photo.title')} className="grid min-w-0 gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-2">
        <h2 className="font-display text-xl leading-snug font-medium text-ink">
          {t('travel.globe.photo.title')}
        </h2>
        <p className="text-sm text-ink-2 tabular-nums">
          {t('travel.globe.photo.count', { count: items.length, total: MAX_PHOTOS })}
        </p>
      </div>

      <div className="grid gap-1.5">
        {canEdit ? (
          <label
            htmlFor="trip-photos-upload"
            className="inline-flex w-fit cursor-pointer items-center gap-2 rounded-md bg-action px-4 py-2 text-md font-medium text-on-action shadow-1 hover:bg-action-strong focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-action"
          >
            <ImagePlus aria-hidden="true" className="size-4" />
            {uploading ? t('travel.globe.photo.uploading') : t('travel.globe.photo.upload')}
          </label>
        ) : null}
        <input
          id="trip-photos-upload"
          type="file"
          accept={ACCEPTED.join(',')}
          multiple
          disabled={full || uploading || !canEdit}
          className="sr-only"
          onChange={(event) => {
            const selected = [...(event.target.files ?? [])];
            event.target.value = '';
            if (selected.length > 0) void send(selected);
          }}
        />
        {full ? <p className="text-sm text-ink-2">{t('travel.globe.photo.limit')}</p> : null}
        {errors.length === 0 ? null : (
          <ul aria-live="polite" className="grid gap-1">
            {errors.map((message) => (
              <li key={message} role="alert" className="text-sm text-danger-ink">
                {message}
              </li>
            ))}
          </ul>
        )}
      </div>

      {items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('travel.globe.photo.emptyTitle')}
          description={t('travel.globe.photo.emptyDescription')}
        />
      ) : (
        <ul className="grid grid-cols-3 gap-2 sm:grid-cols-5">
          {items.map((photo, index) => {
            const isCover = currentTrip.coverFileId === photo.fileId;
            const name = photoName(photo, index);
            return (
              <li key={photo.id} className="grid min-w-0 gap-1">
                <button
                  type="button"
                  className="block overflow-hidden rounded-lg border border-line bg-surface-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                  aria-label={t('travel.globe.photo.alt', {
                    index: index + 1,
                    total: items.length,
                  })}
                  onClick={() => {
                    setPreview(index);
                  }}
                >
                  <img
                    src={photoSrc(photo.fileId)}
                    alt={name}
                    loading="lazy"
                    className="aspect-square w-full object-cover"
                  />
                </button>
                <div className="flex flex-wrap items-center gap-1">
                  {isCover ? <Badge tone="area">{t('travel.globe.photo.cover')}</Badge> : null}
                  {canEdit ? (
                    <DropdownMenu>
                      <DropdownMenuTrigger asChild>
                        <Button
                          type="button"
                          size="sm"
                          variant="ghost"
                          aria-label={t('travel.globe.photo.menu', { name })}
                        >
                          <MoreHorizontal aria-hidden="true" />
                        </Button>
                      </DropdownMenuTrigger>
                      <DropdownMenuContent align="end">
                        {isCover ? null : (
                          <DropdownMenuItem
                            onSelect={() => {
                              setCover(photo);
                            }}
                          >
                            <ImagePlus aria-hidden="true" />
                            {t('travel.globe.photo.useAsCover')}
                          </DropdownMenuItem>
                        )}
                        <DropdownMenuItem
                          onSelect={() => {
                            setEditing(photo);
                          }}
                        >
                          <Pencil aria-hidden="true" />
                          {t('travel.globe.photo.edit', { name })}
                        </DropdownMenuItem>
                        {canOwn ? (
                          <>
                            <DropdownMenuSeparator />
                            <DropdownMenuItem
                              tone="danger"
                              onSelect={() => {
                                setDeleting(photo);
                              }}
                            >
                              <Trash2 aria-hidden="true" />
                              {t('travel.globe.photo.delete', { name })}
                            </DropdownMenuItem>
                          </>
                        ) : null}
                      </DropdownMenuContent>
                    </DropdownMenu>
                  ) : null}
                </div>
                {photo.caption === null ? null : (
                  <p className="min-w-0 text-sm break-words text-ink-2">
                    <bdi>{photo.caption}</bdi>
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {preview === null ? null : (
        <PhotoPreview
          photos={items}
          initialIndex={preview}
          onClose={() => {
            setPreview(null);
          }}
        />
      )}

      {editing === null ? null : (
        <EditPhotoDialog
          open
          onOpenChange={(open) => {
            if (!open) setEditing(null);
          }}
          tripId={trip.id}
          photo={editing}
        />
      )}

      <AlertDialog
        open={deleting !== null}
        onOpenChange={(open) => {
          if (!open) setDeleting(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogTitle>{t('travel.globe.photo.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('travel.globe.photo.deleteDescription', {
              name:
                deleting === null
                  ? ''
                  : photoName(
                      deleting,
                      items.findIndex((item) => item.id === deleting.id),
                    ),
            })}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
              {t('travel.globe.photo.deleteConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </section>
  );
}
