import type {
  DreamImagePair,
  DreamImageSearchItem,
  DreamImageSource,
  DreamAppPhoto,
} from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  Input,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@cupula/ui';
import { useEffect, useState } from 'react';
import { API_PREFIX } from '../../api/client.ts';
import { dreamOpenverseImageUrl, dreamOpenverseThumbUrl } from '../../api/dream-images.ts';
import {
  useDreamAppPhotos,
  useDreamImageSearch,
  useUploadDreamImage,
} from '../../api/dream-hooks.ts';
import { useSettings } from '../../api/hooks.ts';
import { dreamFileSrc } from './dream-format.tsx';
import { DreamImageError, reduceDreamImage, type DreamReducedImage } from './image-reduce.ts';

export interface ImagePickerIo {
  readonly reduce: (file: File) => Promise<DreamReducedImage>;
  readonly download: (url: string) => Promise<File>;
}

const DEFAULT_IO: ImagePickerIo = {
  reduce: (file) => reduceDreamImage(file),
  download: async (url) => {
    const response = await fetch(url, { credentials: 'same-origin', cache: 'no-store' });
    if (!response.ok) throw new Error('download_failed');
    const blob = await response.blob();
    const type = blob.type === '' ? 'image/png' : blob.type;
    const name = url.split('/').pop() ?? 'imagem';
    return new File([blob], name, { type });
  },
};

export interface ImagePickerProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly scope: string | null;
  readonly onPicked?: (pair: DreamImagePair) => void;
  readonly io?: Partial<ImagePickerIo> | undefined;
}

interface GroupedPhotos {
  readonly travel: readonly DreamAppPhoto[];
  readonly note: readonly DreamAppPhoto[];
}

function groupPhotos(photos: readonly DreamAppPhoto[]): GroupedPhotos {
  return {
    travel: photos.filter((photo) => photo.group === 'travel'),
    note: photos.filter((photo) => photo.group === 'note'),
  };
}

export function ImagePicker({ open, onOpenChange, scope, onPicked, io }: ImagePickerProps) {
  const t = useT();
  const { toast } = useToast();
  const settings = useSettings();
  const photos = useDreamAppPhotos();
  const upload = useUploadDreamImage();
  const [term, setTerm] = useState('');
  const [submitted, setSubmitted] = useState('');
  const [page, setPage] = useState(1);
  const [sending, setSending] = useState(false);
  const [errors, setErrors] = useState<readonly string[]>([]);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const online = settings.data?.online.enabled ?? true;
  const search = useDreamImageSearch(submitted, page, online && submitted !== '');
  const reduce = io?.reduce ?? DEFAULT_IO.reduce;
  const download = io?.download ?? DEFAULT_IO.download;

  useEffect(
    () => () => {
      if (previewUrl !== null && typeof URL.revokeObjectURL === 'function') {
        URL.revokeObjectURL(previewUrl);
      }
    },
    [previewUrl],
  );

  const fail = (message: string) => {
    setErrors([message]);
  };

  const send = async (
    source: DreamImageSource,
    file: File,
    extra: { readonly openverseId?: string } = {},
  ) => {
    setErrors([]);
    if (file.size > LIMITS.dreamImageMaxBytes) {
      fail(t('dreamImage.picker.tooLarge', { name: file.name }));
      return;
    }
    setSending(true);
    try {
      const reduced = await reduce(file);
      const pair = await upload.mutateAsync({
        file: reduced.file,
        thumb: reduced.thumb,
        cupolaId: scope,
        source,
        ...(extra.openverseId === undefined ? {} : { openverseId: extra.openverseId }),
      });
      onPicked?.(pair);
      toast({ tone: 'success', title: t('dreamImage.picker.picked') });
      onOpenChange(false);
    } catch (error) {
      if (error instanceof DreamImageError && error.code === 'too_large') {
        fail(t('dreamImage.picker.tooLarge', { name: error.fileName }));
      } else if (error instanceof DreamImageError) {
        fail(t('dreamImage.picker.unreadable', { name: error.fileName }));
      } else {
        fail(t('dreamImage.picker.sendFailed', { name: file.name }));
      }
    } finally {
      setSending(false);
    }
  };

  const chooseFromComputer = (files: readonly File[]) => {
    const file = files[0];
    if (file === undefined) return;
    if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
      fail(t('dreamImage.picker.unsupported', { name: file.name }));
      return;
    }
    if (typeof URL.createObjectURL === 'function') {
      setPreviewUrl(URL.createObjectURL(file));
    }
    void send('upload', file);
  };

  const chooseAppPhoto = (photo: DreamAppPhoto) => {
    void (async () => {
      try {
        const file = await download(`${API_PREFIX}/files/${encodeURIComponent(photo.fileId)}`);
        await send('app', file);
      } catch {
        fail(t('dreamImage.picker.downloadFailed'));
      }
    })();
  };

  const chooseOnline = (item: DreamImageSearchItem) => {
    void (async () => {
      try {
        const file = await download(dreamOpenverseImageUrl(item.id));
        await send('openverse', file, { openverseId: item.id });
      } catch {
        fail(t('dreamImage.picker.downloadFailed'));
      }
    })();
  };

  const photosGrouped = groupPhotos(photos.data?.pages.flatMap((entry) => entry.items) ?? []);
  const searchItems = search.data?.items ?? [];

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="lg">
        <DialogHeader>
          <DialogTitle>{t('dreams.image.title')}</DialogTitle>
        </DialogHeader>
        <Tabs defaultValue="computer" className="min-w-0">
          <TabsList aria-label={t('dreamImage.picker.tabsLabel')}>
            <TabsTrigger value="computer">{t('dreamImage.picker.tabComputer')}</TabsTrigger>
            <TabsTrigger value="app">{t('dreamImage.picker.tabApp')}</TabsTrigger>
            <TabsTrigger value="online">{t('dreamImage.picker.tabOnline')}</TabsTrigger>
          </TabsList>

          <TabsContent value="computer" className="grid gap-3">
            {previewUrl === null ? null : (
              <img
                src={previewUrl}
                alt={t('dreamImage.picker.preview')}
                className="max-h-40 w-auto rounded-md border border-line object-contain"
              />
            )}
            <label
              htmlFor="dream-image-upload"
              className="grid cursor-pointer place-items-center gap-1 rounded-lg border border-dashed border-line-strong bg-surface-2 p-6 text-center text-sm text-ink-2"
              onDragOver={(event) => {
                event.preventDefault();
              }}
              onDrop={(event) => {
                event.preventDefault();
                chooseFromComputer([...event.dataTransfer.files]);
              }}
            >
              <span className="text-md font-medium text-ink">
                {t('dreamImage.picker.dropHint')}
              </span>
              <span className="text-sm text-ink-3">{t('dreamImage.picker.limits')}</span>
            </label>
            <input
              id="dream-image-upload"
              type="file"
              aria-label={t('dreamImage.picker.chooseFile')}
              accept="image/png,image/jpeg,image/webp"
              className="sr-only"
              onChange={(event) => {
                const selected = [...(event.target.files ?? [])];
                event.target.value = '';
                chooseFromComputer(selected);
              }}
            />
          </TabsContent>

          <TabsContent value="app" className="grid gap-3">
            <p className="text-sm text-ink-3">{t('dreamImage.picker.appNote')}</p>
            {photosGrouped.travel.length === 0 && photosGrouped.note.length === 0 ? (
              <p className="text-sm text-ink-3">{t('dreamImage.picker.appEmpty')}</p>
            ) : null}
            {(
              [
                ['travel', photosGrouped.travel, 'dreamImage.picker.appGroupTravel'],
                ['note', photosGrouped.note, 'dreamImage.picker.appGroupNote'],
              ] as const
            ).map(([group, items, key]) =>
              items.length === 0 ? null : (
                <section key={group} className="grid gap-2">
                  <h3 className="text-sm font-semibold text-ink">{t(key)}</h3>
                  <ul className="grid grid-cols-3 gap-2 sm:grid-cols-4">
                    {items.map((photo) => (
                      <li key={photo.fileId} className="grid min-w-0 gap-1">
                        <button
                          type="button"
                          className="block overflow-hidden rounded-md border border-line bg-surface-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                          aria-label={t('dreamImage.picker.use', { title: photo.title })}
                          onClick={() => {
                            chooseAppPhoto(photo);
                          }}
                        >
                          <img
                            src={dreamFileSrc(photo.thumbFileId)}
                            alt={photo.title}
                            className="aspect-square w-full object-cover"
                          />
                        </button>
                        <p className="min-w-0 truncate text-xs text-ink-3">
                          <bdi>{photo.title}</bdi>
                        </p>
                      </li>
                    ))}
                  </ul>
                </section>
              ),
            )}
            {photos.hasNextPage ? (
              <Button
                variant="secondary"
                loading={photos.isFetchingNextPage}
                onClick={() => {
                  void photos.fetchNextPage();
                }}
              >
                {t('dreamImage.picker.loadMore')}
              </Button>
            ) : null}
          </TabsContent>

          <TabsContent value="online" className="grid gap-3">
            {online ? (
              <>
                <form
                  className="flex flex-wrap items-end gap-2"
                  onSubmit={(event) => {
                    event.preventDefault();
                    const trimmed = term.trim();
                    if (trimmed === '') return;
                    setPage(1);
                    setSubmitted(trimmed);
                  }}
                >
                  <label className="grid min-w-0 flex-1 gap-1 text-sm text-ink-2">
                    {t('dreamImage.picker.searchLabel')}
                    <Input
                      value={term}
                      maxLength={LIMITS.dreamSearchTerm}
                      onChange={(event) => {
                        setTerm(event.target.value);
                      }}
                    />
                  </label>
                  <Button type="submit" variant="secondary">
                    {t('dreamImage.picker.searchAction')}
                  </Button>
                </form>
                <p className="text-xs text-ink-3">{t('dreamImage.picker.onlineNote')}</p>
                {submitted === '' ? (
                  <p className="text-sm text-ink-3">{t('dreamImage.picker.searchEmpty')}</p>
                ) : searchItems.length === 0 ? (
                  <p className="text-sm text-ink-3">{t('dreamImage.picker.noResults')}</p>
                ) : (
                  <ul
                    aria-label={t('dreamImage.picker.resultsLabel')}
                    className="grid grid-cols-3 gap-2"
                  >
                    {searchItems.map((item) => (
                      <li key={item.id} className="grid min-w-0 gap-1">
                        <button
                          type="button"
                          className="block overflow-hidden rounded-md border border-line bg-surface-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
                          aria-label={t('dreamImage.picker.use', { title: item.title })}
                          onClick={() => {
                            chooseOnline(item);
                          }}
                        >
                          <img
                            src={dreamOpenverseThumbUrl(item.id)}
                            alt={item.title}
                            className="aspect-[4/3] w-full object-cover"
                          />
                        </button>
                        <p className="min-w-0 truncate text-xs text-ink">
                          <bdi>{item.title}</bdi>
                        </p>
                        <p className="min-w-0 truncate text-xs text-ink-2">
                          <bdi>{item.creator ?? t('dreamImage.picker.noCreator')}</bdi>
                        </p>
                        <p className="text-xs text-ink-3">{licenseLabel(t, item)}</p>
                      </li>
                    ))}
                  </ul>
                )}
                {submitted === '' ? null : (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-xs text-ink-3">{t('dreamImage.picker.page', { page })}</p>
                    {search.data?.hasMore === true ? (
                      <Button
                        variant="secondary"
                        loading={search.isFetching}
                        onClick={() => {
                          setPage((current) => current + 1);
                        }}
                      >
                        {t('dreamImage.picker.more')}
                      </Button>
                    ) : null}
                  </div>
                )}
              </>
            ) : (
              <div
                role="note"
                className="grid gap-1 rounded-lg border border-line bg-surface-2 p-4"
              >
                <p className="text-md font-medium text-ink">{t('dreamImage.picker.onlineOff')}</p>
                <p className="text-sm text-ink-2">{t('dreamImage.picker.onlineOffHelp')}</p>
              </div>
            )}
          </TabsContent>
        </Tabs>

        {sending ? (
          <p role="status" className="text-sm text-ink-2">
            {t('dreamImage.picker.sending')}
          </p>
        ) : null}
        {errors.length === 0 ? null : (
          <ul aria-live="polite" className="grid gap-1">
            {errors.map((message) => (
              <li key={message} role="alert" className="text-sm text-danger-ink">
                {message}
              </li>
            ))}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
}

function licenseLabel(t: Translate, item: DreamImageSearchItem): string {
  if (item.license === 'cc0') return t('dreamImage.license.cc0');
  const base = t(item.license === 'by' ? 'dreamImage.license.by' : 'dreamImage.license.bySa');
  return item.licenseVersion === null ? base : `${base} ${item.licenseVersion}`;
}
