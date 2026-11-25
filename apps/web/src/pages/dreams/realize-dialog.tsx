import type { Dream, DreamImagePair } from '@cupula/contracts';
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
  Textarea,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { useRealizeDream } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { ImagePicker } from './image-picker.tsx';
import { undoLatestActivity } from './dream-undo.ts';

function todayDay(): string {
  const now = new Date();
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const day = String(now.getDate()).padStart(2, '0');
  return `${String(now.getFullYear())}-${month}-${day}`;
}

export interface RealizeDreamDialogProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dream: Dream;
}

export function RealizeDreamDialog({ open, onOpenChange, dream }: RealizeDreamDialogProps) {
  const t = useT();
  const realize = useRealizeDream();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const client = useQueryClient();
  const [day, setDay] = useState(todayDay);
  const [note, setNote] = useState('');
  const [errors, setErrors] = useState<{ day?: string }>({});
  const [pickerOpen, setPickerOpen] = useState(false);
  const [photo, setPhoto] = useState<DreamImagePair | null>(null);

  const submit = () => {
    if (day === '') {
      setErrors({ day: t('dreams.realize.emptyDay') });
      return;
    }
    if (day > todayDay()) {
      setErrors({ day: t('dreams.realize.futureDay') });
      return;
    }
    realize.mutate(
      {
        id: dream.id,
        input: {
          day,
          note: note.trim() === '' ? null : note.trim(),
          ...(photo === null
            ? {}
            : {
                photo: {
                  fileId: photo.fileId,
                  thumbFileId: photo.thumbFileId,
                  source: photo.source,
                  ...(photo.credit === null ? {} : { credit: photo.credit }),
                },
              }),
        },
      },
      {
        onSuccess: () => {
          onOpenChange(false);
          setNote('');
          setErrors({});
          toast({
            tone: 'success',
            title: t('dreams.realize.done'),
            description: dream.title,
            action: {
              label: t('dreams.realize.undo'),
              altText: t('dreams.realize.undoAlt', { title: dream.title }),
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await undoLatestActivity(['dream_realize'], dream.id);
                    if (!restored) {
                      toast({ tone: 'danger', title: t('dreams.realize.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries();
                    toast({ tone: 'success', title: t('dreams.realize.undone') });
                  } catch (error) {
                    notifyError(error, t('dreams.realize.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('dreams.realize.failed'));
        },
      },
    );
  };

  return (
    <>
      <Dialog open={open} onOpenChange={onOpenChange}>
        <DialogContent closeLabel={t('common.close')}>
          <DialogHeader>
            <DialogTitle>{t('dreams.realize.title')}</DialogTitle>
            <DialogDescription>{t('dreams.realize.description')}</DialogDescription>
          </DialogHeader>
          <form
            className="grid gap-3"
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <Field label={t('dreams.realize.day')} error={errors.day}>
              <Input
                type="date"
                value={day}
                onChange={(event) => {
                  setDay(event.target.value);
                  setErrors({});
                }}
              />
            </Field>
            <Field label={t('dreams.realize.note')}>
              <Textarea
                rows={3}
                value={note}
                placeholder={t('dreams.realize.notePlaceholder')}
                onChange={(event) => {
                  setNote(event.target.value);
                }}
              />
            </Field>
            <Field label={t('dreams.realize.photo')}>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="secondary"
                  onClick={() => {
                    setPickerOpen(true);
                  }}
                >
                  {photo === null
                    ? t('dreams.realize.choosePhoto')
                    : t('dreams.realize.changePhoto')}
                </Button>
                {photo === null ? null : (
                  <Button
                    variant="ghost"
                    onClick={() => {
                      setPhoto(null);
                    }}
                  >
                    {t('dreamImage.detail.remove')}
                  </Button>
                )}
              </div>
            </Field>
            <DialogFooter>
              <Button
                variant="secondary"
                onClick={() => {
                  onOpenChange(false);
                }}
              >
                {t('common.cancel')}
              </Button>
              <Button type="submit" loading={realize.isPending}>
                {t('dreams.realize.confirm')}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <ImagePicker
        open={pickerOpen}
        onOpenChange={setPickerOpen}
        scope={dream.cupolaId}
        onPicked={(pair) => {
          setPhoto(pair);
        }}
      />
    </>
  );
}
