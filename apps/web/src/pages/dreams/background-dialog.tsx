import type {
  DreamBoardBackground,
  DreamBoardBackgroundInput,
  DreamBoardDetail,
} from '@cupula/contracts';
import type { Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  useTheme,
  useToast,
} from '@cupula/ui';
import { useEffect, useState, type ReactNode } from 'react';
import { useSetDreamBoardBackground } from '../../api/dream-board-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { dreamFileSrc } from './dream-format.tsx';
import { ImagePicker, type ImagePickerIo } from './image-picker.tsx';
import {
  DARK_TEXT_LUMINANCE,
  FALLBACK_MEAN_LUMINANCE,
  LIGHT_TEXT_LUMINANCE,
  Veil,
  measureMeanLuminance,
} from './veil.tsx';

const BACKGROUND_LABEL_KEY = {
  paper: 'dreamImage.background.paper',
  lavender: 'dreamImage.background.lavender',
  night: 'dreamImage.background.night',
  mist: 'dreamImage.background.mist',
  image: 'dreamImage.background.image',
} as const satisfies Record<DreamBoardBackground, `dreamImage.background.${string}`>;

const BACKGROUND_CLASS = {
  paper: 'bg-surface',
  lavender:
    'bg-[linear-gradient(140deg,var(--area-dreams-soft),var(--area-dreams-wash)_55%,var(--area-dreams-mid))]',
  night:
    'bg-[radial-gradient(circle_at_20%_18%,var(--area-dreams-mid),var(--area-dreams-deep)_72%)]',
  mist: 'bg-[linear-gradient(180deg,var(--area-dreams-soft),var(--area-dreams-wash)_58%,var(--area-dreams-mid))]',
  image: '',
} as const satisfies Record<DreamBoardBackground, string>;

export function backgroundLabel(t: Translate, background: DreamBoardBackground): string {
  return t(BACKGROUND_LABEL_KEY[background]);
}

export interface BoardBackgroundProps {
  readonly board: DreamBoardDetail;
  readonly children?: ReactNode;
}

export function BoardBackground({ board, children }: BoardBackgroundProps) {
  const t = useT();
  const theme = useTheme();
  const src = dreamFileSrc(board.backgroundImage?.thumbFileId ?? null);
  const [measured, setMeasured] = useState<{ src: string; value: number } | null>(null);

  useEffect(() => {
    if (board.background !== 'image' || src === undefined) return undefined;
    let alive = true;
    void measureMeanLuminance(src).then((value) => {
      if (alive) setMeasured({ src, value });
    });
    return () => {
      alive = false;
    };
  }, [board.background, src]);

  const mean =
    src !== undefined && measured !== null && measured.src === src
      ? measured.value
      : FALLBACK_MEAN_LUMINANCE;

  return (
    <div data-background={board.background} className="relative overflow-hidden rounded-xl">
      {board.background === 'image' && src !== undefined ? (
        <>
          <img
            src={src}
            alt={t('dreamImage.background.imageAlt')}
            className="absolute inset-0 size-full object-cover"
          />
          <Veil
            meanLuminance={mean}
            textLuminance={theme.resolved === 'dark' ? DARK_TEXT_LUMINANCE : LIGHT_TEXT_LUMINANCE}
          />
        </>
      ) : (
        <span
          aria-hidden="true"
          className={`absolute inset-0 ${BACKGROUND_CLASS[board.background]}`}
        />
      )}
      <div className="relative">{children}</div>
    </div>
  );
}

export interface BackgroundDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly board: DreamBoardDetail;
  readonly measure?: (src: string) => Promise<number>;
  readonly pickerIo?: Partial<ImagePickerIo>;
}

const READY_BACKGROUNDS = ['paper', 'lavender', 'night', 'mist'] as const;

export function BackgroundDialog({
  open,
  onOpenChange,
  board,
  measure = measureMeanLuminance,
  pickerIo,
}: BackgroundDialogProps) {
  const t = useT();
  const theme = useTheme();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const setBackground = useSetDreamBoardBackground();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [measured, setMeasured] = useState<{ src: string; value: number } | null>(null);
  const thumbnail = dreamFileSrc(board.backgroundImage?.thumbFileId ?? null);

  useEffect(() => {
    if (board.background !== 'image' || thumbnail === undefined) return undefined;
    let alive = true;
    void measure(thumbnail).then((value) => {
      if (alive) setMeasured({ src: thumbnail, value });
    });
    return () => {
      alive = false;
    };
  }, [board.background, thumbnail, measure]);

  const mean =
    thumbnail !== undefined && measured !== null && measured.src === thumbnail
      ? measured.value
      : FALLBACK_MEAN_LUMINANCE;

  const apply = (input: DreamBoardBackgroundInput) => {
    setBackground.mutate(
      { id: board.id, input },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('dreamImage.background.changed') });
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('dreamImage.background.changeFailed'));
        },
      },
    );
  };

  const choose = (background: DreamBoardBackground) => {
    if (background === 'image') {
      setPickerOpen(true);
      return;
    }
    apply({ background });
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent closeLabel={t('common.close')} size="lg">
          <DialogHeader>
            <DialogTitle>{t('dreamImage.background.title')}</DialogTitle>
            <DialogDescription>{t('dreamImage.background.description')}</DialogDescription>
          </DialogHeader>

          <div
            role="radiogroup"
            aria-label={t('dreamImage.background.groupLabel')}
            className="grid gap-3 sm:grid-cols-2"
          >
            {[...READY_BACKGROUNDS, 'image' as const].map((background) => (
              <button
                key={background}
                type="button"
                role="radio"
                aria-checked={board.background === background}
                onClick={() => {
                  choose(background);
                }}
                className="grid gap-2 rounded-lg border border-line bg-surface p-2 text-left focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action aria-checked:border-area-mid aria-checked:shadow-2"
              >
                <span
                  aria-hidden="true"
                  className={`block h-16 rounded-md border border-line ${
                    background === 'image' ? 'bg-area-soft' : BACKGROUND_CLASS[background]
                  }`}
                />
                <span className="text-sm font-medium text-ink">
                  {backgroundLabel(t, background)}
                </span>
              </button>
            ))}
          </div>

          {board.background === 'image' && thumbnail !== undefined ? (
            <div className="relative overflow-hidden rounded-lg border border-line">
              <img
                src={thumbnail}
                alt={t('dreamImage.background.preview')}
                className="aspect-[16/10] w-full object-cover"
              />
              <Veil
                meanLuminance={mean}
                textLuminance={
                  theme.resolved === 'dark' ? DARK_TEXT_LUMINANCE : LIGHT_TEXT_LUMINANCE
                }
              />
              <p className="absolute right-2 bottom-2 left-2 text-sm text-ink">
                {t('dreamImage.background.previewNote')}
              </p>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <ImagePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        scope={board.cupolaId}
        io={pickerIo}
        onPicked={(pair) => {
          apply({
            background: 'image',
            upload: { fileId: pair.fileId, thumbFileId: pair.thumbFileId },
          });
        }}
      />
    </>
  );
}
