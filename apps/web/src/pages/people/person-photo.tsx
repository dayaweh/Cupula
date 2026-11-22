import { LIMITS, PERSON_PHOTO_MAX_BYTES } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from '@cupula/ui';
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { PersonAvatar } from './person-avatar.tsx';

export const PERSON_PHOTO_ACCEPT = 'image/png,image/jpeg,image/webp';
const ALLOWED_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp']);

export type PhotoFileProblem = 'invalidType' | 'tooLarge';

export function validatePhotoFile(file: File): PhotoFileProblem | null {
  if (!ALLOWED_TYPES.has(file.type)) return 'invalidType';
  if (file.size > PERSON_PHOTO_MAX_BYTES) return 'tooLarge';
  return null;
}

export interface CropOptions {
  readonly zoom: number;
  readonly horizontal: number;
  readonly vertical: number;
  readonly size?: number;
}

async function loadImage(
  source: Blob,
): Promise<CanvasImageSource & { width: number; height: number }> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(source);
    return bitmap;
  }
  const url = URL.createObjectURL(source);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => {
        resolve();
      };
      image.onerror = () => {
        reject(new Error('image'));
      };
      image.src = url;
    });
    return image;
  } finally {
    URL.revokeObjectURL(url);
  }
}

export async function cropPhotoSquare(source: File, options: CropOptions): Promise<Blob> {
  const size = options.size ?? LIMITS.peoplePhotoSide;
  const image = await loadImage(source);
  const zoom = Math.min(3, Math.max(1, options.zoom));
  const side = Math.min(image.width, image.height) / zoom;
  const sx = Math.max(0, (image.width - side) * (options.horizontal / 100));
  const sy = Math.max(0, (image.height - side) * (options.vertical / 100));

  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('sem canvas');
  context.drawImage(image, sx, sy, side, side, 0, 0, size, size);

  const encode = (type: string): Promise<Blob | null> =>
    new Promise((resolve) => {
      canvas.toBlob(
        (blob) => {
          resolve(blob);
        },
        type,
        0.9,
      );
    });

  return (
    (await encode('image/webp')) ??
    (await encode('image/png')) ??
    Promise.reject(new Error('sem blob'))
  );
}

function objectUrl(file: File): string {
  return URL.createObjectURL(file);
}

export interface PersonPhotoFieldProps {
  readonly name: string;
  readonly photoFileId: string | null;
  readonly onPick: (file: File) => void;
  readonly onRemove: () => void;
  readonly onUndo?: (() => void) | undefined;
  readonly busy?: boolean;
  readonly error?: string | undefined;
  readonly disabled?: boolean;
}

export function PersonPhotoField({
  name,
  photoFileId,
  onPick,
  onRemove,
  onUndo,
  busy = false,
  error,
  disabled = false,
}: PersonPhotoFieldProps) {
  const t = useT();
  const inputId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [problem, setProblem] = useState<PhotoFileProblem | null>(null);
  const [selected, setSelected] = useState<File | null>(null);

  const readFile = (file: File) => {
    const found = validatePhotoFile(file);
    if (found !== null) {
      setProblem(found);
      setSelected(null);
      return;
    }
    setProblem(null);
    setSelected(file);
  };

  const problemText =
    problem === 'invalidType'
      ? t('people.photo.invalidType')
      : problem === 'tooLarge'
        ? t('people.photo.tooLarge')
        : undefined;

  return (
    <div className="grid gap-2">
      <p className="text-md font-medium text-ink">{t('people.photo.title')}</p>
      <div className="flex flex-wrap items-center gap-3">
        <PersonAvatar name={name} photoFileId={photoFileId} size="xl" />
        <div className="flex flex-wrap gap-2">
          <input
            ref={inputRef}
            id={inputId}
            type="file"
            accept={PERSON_PHOTO_ACCEPT}
            className="sr-only"
            aria-label={t('people.photo.choose')}
            disabled={disabled || busy}
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file !== undefined) readFile(file);
            }}
          />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="max-sm:min-h-11"
            disabled={disabled || busy}
            onClick={() => {
              inputRef.current?.click();
            }}
          >
            {photoFileId === null ? t('people.photo.choose') : t('people.photo.change')}
          </Button>
          {photoFileId === null ? null : (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              disabled={disabled || busy}
              onClick={onRemove}
            >
              {t('people.photo.remove')}
            </Button>
          )}
          {photoFileId === null && onUndo !== undefined ? (
            <Button
              type="button"
              size="sm"
              variant="ghost"
              className="max-sm:min-h-11"
              disabled={disabled || busy}
              onClick={onUndo}
            >
              {t('people.photo.undo')}
            </Button>
          ) : null}
        </div>
      </div>
      <p className="text-sm text-ink-3">{t('people.photo.hint')}</p>
      {problemText === undefined ? null : (
        <p role="alert" className="text-sm font-medium text-danger-ink">
          {problemText}
        </p>
      )}
      {error === undefined ? null : (
        <p role="alert" className="text-sm font-medium text-danger-ink">
          {error}
        </p>
      )}
      {selected === null ? null : (
        <PhotoCropDialog
          file={selected}
          name={name}
          onCancel={() => {
            setSelected(null);
          }}
          onConfirm={(file) => {
            setSelected(null);
            onPick(file);
          }}
        />
      )}
    </div>
  );
}

export interface PhotoCropDialogProps {
  readonly file: File;
  readonly name: string;
  readonly onCancel: () => void;
  readonly onConfirm: (file: File) => void;
}

export function PhotoCropDialog({ file, name, onCancel, onConfirm }: PhotoCropDialogProps) {
  const t = useT();
  const [zoom, setZoom] = useState('1');
  const [horizontal, setHorizontal] = useState('50');
  const [vertical, setVertical] = useState('50');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const url = useMemo(() => objectUrl(file), [file]);

  useEffect(() => {
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [url]);

  const confirm = () => {
    setBusy(true);
    setError(false);
    void (async () => {
      try {
        const blob = await cropPhotoSquare(file, {
          zoom: Number(zoom),
          horizontal: Number(horizontal),
          vertical: Number(vertical),
        });
        const cropped = new File([blob], 'foto.webp', { type: blob.type });
        setBusy(false);
        onConfirm(cropped);
      } catch {
        setBusy(false);
        setError(true);
      }
    })();
  };

  return (
    <Dialog open>
      <DialogContent closeLabel={t('common.close')}>
        <DialogHeader>
          <DialogTitle>{t('people.photo.cropTitle')}</DialogTitle>
          <DialogDescription>
            <bdi>{t('people.photo.cropDescription')}</bdi>
          </DialogDescription>
        </DialogHeader>

        <div className="mx-auto grid w-full max-w-72 gap-2">
          <div className="relative aspect-square w-full overflow-hidden rounded-lg border border-line bg-surface-2">
            <img
              src={url}
              alt={t('people.photo.preview')}
              className="absolute inset-0 size-full object-contain"
            />
            <img
              src={url}
              alt=""
              aria-hidden="true"
              className="absolute inset-0 size-full object-cover"
              style={{
                transform: `scale(${String(Number(zoom))}) translate(${String(
                  (Number(horizontal) - 50) / 2,
                )}%, ${String((Number(vertical) - 50) / 2)}%)`,
              }}
            />
          </div>
          <p className="text-center text-sm text-ink-3">
            <bdi>{name}</bdi>
          </p>
        </div>

        <Field label={t('people.photo.zoom')}>
          <Input
            type="range"
            min={1}
            max={3}
            step={0.1}
            value={zoom}
            onChange={(event) => {
              setZoom(event.target.value);
            }}
          />
        </Field>
        <Field label={t('people.photo.horizontal')}>
          <Input
            type="range"
            min={0}
            max={100}
            step={1}
            value={horizontal}
            onChange={(event) => {
              setHorizontal(event.target.value);
            }}
          />
        </Field>
        <Field label={t('people.photo.vertical')}>
          <Input
            type="range"
            min={0}
            max={100}
            step={1}
            value={vertical}
            onChange={(event) => {
              setVertical(event.target.value);
            }}
          />
        </Field>

        {error ? (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {t('people.photo.cropFailed')}
          </p>
        ) : null}

        <DialogFooter>
          <Button
            type="button"
            variant="secondary"
            className="max-sm:min-h-11"
            disabled={busy}
            onClick={onCancel}
          >
            {t('people.photo.cancel')}
          </Button>
          <Button type="button" className="max-sm:min-h-11" loading={busy} onClick={confirm}>
            {t('people.photo.use')}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
