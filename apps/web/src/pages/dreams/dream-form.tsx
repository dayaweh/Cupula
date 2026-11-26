import type { DreamDetail, DreamHorizonKind } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Select,
  Textarea,
  useToast,
} from '@cupula/ui';
import { useEffect, useState } from 'react';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useDreamBoard } from '../../api/dream-board-hooks.ts';
import { useCreateDream, useDream, useUpdateDream } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useLifeAreas, useTags } from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

export const NEW_DREAM_SHORTCUT = 'S';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function useNewDreamShortcut(onOpen: () => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 's') return;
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

interface FormErrors {
  readonly title?: string | undefined;
  readonly phrase?: string | undefined;
  readonly year?: string | undefined;
  readonly day?: string | undefined;
}

export interface DreamFormProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly dreamId?: string | null;
  readonly boardId?: string | null;
  readonly at?: { readonly x: number; readonly y: number } | undefined;
  readonly onSaved?: (dream: DreamDetail) => void;
}

export function DreamForm({
  open,
  onOpenChange,
  dreamId = null,
  boardId = null,
  at,
  onSaved,
}: DreamFormProps) {
  const t = useT();
  const editing = dreamId !== null;
  const detail = useDream(dreamId ?? '', open && editing);
  const board = useDreamBoard(boardId ?? '', open && !editing && boardId !== null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        size="lg"
        closeLabel={t('common.close')}
        className="max-h-[calc(100dvh-2rem)] overflow-y-auto max-sm:h-dvh max-sm:max-h-[100dvh] max-sm:w-[calc(100%+2rem)] max-sm:max-w-none max-sm:rounded-none max-sm:border-0"
      >
        <DialogHeader>
          <DialogTitle>
            {editing ? t('dreams.form.editTitle') : t('dreams.form.createTitle')}
          </DialogTitle>
          <DialogDescription>
            {editing ? t('dreams.form.editDescription') : t('dreams.form.createDescription')}
          </DialogDescription>
        </DialogHeader>

        {!open ? null : editing ? (
          detail.isPending ? (
            <LoadingRows label={t('dreams.detail.loading')} rows={4} />
          ) : detail.isError ? (
            <LoadError
              title={t('dreams.detail.errorTitle')}
              error={detail.error}
              size="sm"
              onRetry={() => {
                void detail.refetch();
              }}
            />
          ) : (
            <DreamFormBody
              key={detail.data.id}
              detail={detail.data}
              boardId={null}
              boardCupolaId={null}
              onOpenChange={onOpenChange}
              {...(onSaved === undefined ? {} : { onSaved })}
            />
          )
        ) : boardId !== null && board.isPending ? (
          <LoadingRows label={t('dreams.detail.loading')} rows={2} />
        ) : (
          <DreamFormBody
            boardId={boardId}
            boardCupolaId={boardId === null ? null : (board.data?.cupolaId ?? null)}
            {...(at === undefined ? {} : { at })}
            onOpenChange={onOpenChange}
            {...(onSaved === undefined ? {} : { onSaved })}
          />
        )}
      </DialogContent>
    </Dialog>
  );
}

interface DreamFormBodyProps {
  readonly detail?: DreamDetail;
  readonly boardId: string | null;
  readonly boardCupolaId: string | null;
  readonly at?: { readonly x: number; readonly y: number } | undefined;
  readonly onOpenChange: (open: boolean) => void;
  readonly onSaved?: (dream: DreamDetail) => void;
}

function DreamFormBody({
  detail,
  boardId,
  boardCupolaId,
  at,
  onOpenChange,
  onSaved,
}: DreamFormBodyProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const cupolas = useCupolas();
  const areas = useLifeAreas();
  const tags = useTags();
  const create = useCreateDream();
  const update = useUpdateDream();

  const [title, setTitle] = useState(detail?.title ?? '');
  const [phrase, setPhrase] = useState(detail?.phrase ?? '');
  const [horizonKind, setHorizonKind] = useState<DreamHorizonKind>(
    detail?.horizon.kind ?? 'someday',
  );
  const [year, setYear] = useState(
    detail?.horizon.year === null || detail?.horizon.year === undefined
      ? String(new Date().getFullYear())
      : String(detail.horizon.year),
  );
  const [day, setDay] = useState(detail?.horizon.day ?? '');
  const [lifeAreaId, setLifeAreaId] = useState(detail?.lifeAreaId ?? '');
  const [cupolaId, setCupolaId] = useState(detail?.cupolaId ?? '');
  const [tagIds, setTagIds] = useState<string[]>(() => [...(detail?.tagIds ?? [])]);
  const [errors, setErrors] = useState<FormErrors>({});
  const editing = detail !== undefined;
  const scopeCupolaId = boardCupolaId ?? cupolaId;

  const toggleTag = (id: string, checked: boolean) => {
    setTagIds((current) => (checked ? [...current, id] : current.filter((item) => item !== id)));
  };

  const validate = (): FormErrors => {
    const next: { title?: string; phrase?: string; year?: string; day?: string } = {};
    const trimmed = title.trim();
    if (trimmed === '') next.title = t('dreams.form.emptyTitle');
    else if (trimmed.length > 120) next.title = t('dreams.form.titleTooLong');
    if (phrase.length > 280) next.phrase = t('dreams.form.phraseTooLong');
    if (horizonKind === 'year') {
      const value = Number(year);
      if (!Number.isInteger(value) || value < 2_000 || value > 2_200) {
        next.year = t('dreams.form.yearInvalid');
      }
    }
    if (horizonKind === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(day))) {
        next.day = t('dreams.form.dayInvalid');
      }
    }
    return next;
  };

  const submit = () => {
    const found = validate();
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const trimmed = title.trim();
    const horizon =
      horizonKind === 'year'
        ? { kind: 'year' as const, year: Number(year) }
        : horizonKind === 'date'
          ? { kind: 'date' as const, day }
          : { kind: 'someday' as const };
    const phraseValue = phrase.trim() === '' ? null : phrase.trim();
    const lifeArea = lifeAreaId === '' ? null : lifeAreaId;

    if (editing) {
      update.mutate(
        {
          id: detail.id,
          input: {
            baseRevision: detail.revision,
            title: trimmed,
            phrase: phraseValue,
            lifeAreaId: lifeArea,
            horizon,
            tagIds,
          },
        },
        {
          onSuccess: (dream) => {
            toast({ tone: 'success', title: t('dreams.form.saved') });
            onSaved?.(dream);
            onOpenChange(false);
          },
          onError: (error) => {
            notifyError(error, t('dreams.form.failed'));
          },
        },
      );
      return;
    }

    create.mutate(
      {
        title: trimmed,
        phrase: phraseValue,
        ...(scopeCupolaId === '' ? {} : { cupolaId: scopeCupolaId }),
        ...(lifeArea === null ? {} : { lifeAreaId: lifeArea }),
        horizon,
        tagIds,
        ...(boardId === null ? {} : { boardId }),
        ...(at === undefined ? {} : { at }),
      },
      {
        onSuccess: (dream) => {
          toast({ tone: 'success', title: t('dreams.form.created') });
          onSaved?.(dream);
          onOpenChange(false);
        },
        onError: (error) => {
          notifyError(error, t('dreams.form.failed'));
        },
      },
    );
  };

  const pending = create.isPending || update.isPending;
  const sharedCupolas = (cupolas.data?.items ?? []).filter((cupola) => !cupola.isPersonal);

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
    >
      <Field label={t('dreams.form.title')} error={errors.title}>
        <Input
          value={title}
          placeholder={t('dreams.form.titlePlaceholder')}
          onChange={(event) => {
            setTitle(event.target.value);
            setErrors((current) => ({ ...current, title: undefined }));
          }}
        />
      </Field>

      <Field label={t('dreams.form.phrase')} error={errors.phrase}>
        <Textarea
          rows={3}
          value={phrase}
          placeholder={t('dreams.form.phrasePlaceholder')}
          onChange={(event) => {
            setPhrase(event.target.value);
            setErrors((current) => ({ ...current, phrase: undefined }));
          }}
        />
      </Field>

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label={t('dreams.form.horizon')}>
          <Select
            value={horizonKind}
            onChange={(event) => {
              setHorizonKind(event.target.value as DreamHorizonKind);
              setErrors((current) => ({ ...current, year: undefined, day: undefined }));
            }}
          >
            <option value="someday">{t('dreams.form.horizonSomeday')}</option>
            <option value="year">{t('dreams.form.horizonYear')}</option>
            <option value="date">{t('dreams.form.horizonDate')}</option>
          </Select>
        </Field>

        {horizonKind === 'year' ? (
          <Field label={t('dreams.form.year')} error={errors.year}>
            <Input
              type="number"
              value={year}
              onChange={(event) => {
                setYear(event.target.value);
                setErrors((current) => ({ ...current, year: undefined }));
              }}
            />
          </Field>
        ) : null}

        {horizonKind === 'date' ? (
          <Field label={t('dreams.form.day')} error={errors.day}>
            <Input
              type="date"
              value={day}
              onChange={(event) => {
                setDay(event.target.value);
                setErrors((current) => ({ ...current, day: undefined }));
              }}
            />
          </Field>
        ) : null}

        <Field label={t('dreams.form.area')}>
          <Select
            value={lifeAreaId}
            disabled={editing && detail.cupolaId !== null}
            onChange={(event) => {
              setLifeAreaId(event.target.value);
            }}
          >
            <option value="">{t('dreams.form.noArea')}</option>
            {(areas.data?.items ?? []).map((area) => (
              <option key={area.id} value={area.id}>
                {area.name}
              </option>
            ))}
          </Select>
        </Field>

        <Field label={t('dreams.form.cupola')}>
          <Select
            value={scopeCupolaId}
            disabled={editing || boardCupolaId !== null}
            onChange={(event) => {
              setCupolaId(event.target.value);
            }}
          >
            <option value="">{t('dreams.form.personal')}</option>
            {sharedCupolas.map((cupola) => (
              <option key={cupola.id} value={cupola.id}>
                {cupola.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>

      <fieldset className="grid gap-2">
        <legend className="text-sm font-medium text-ink">{t('dreams.form.tags')}</legend>
        {(tags.data?.items ?? []).length === 0 ? (
          <p className="text-sm text-ink-3">{t('dreams.form.noTags')}</p>
        ) : (
          <ul className="flex flex-wrap gap-x-4 gap-y-2">
            {(tags.data?.items ?? []).map((tag) => (
              <li key={tag.id} className="flex items-center gap-2">
                <Checkbox
                  id={`dream-tag-${tag.id}`}
                  checked={tagIds.includes(tag.id)}
                  disabled={!tagIds.includes(tag.id) && tagIds.length >= 20}
                  onCheckedChange={(checked) => {
                    toggleTag(tag.id, checked === true);
                  }}
                />
                <label htmlFor={`dream-tag-${tag.id}`} className="text-sm text-ink">
                  <bdi>{tag.name}</bdi>
                </label>
              </li>
            ))}
          </ul>
        )}
        <p className="text-xs text-ink-3">{t('dreams.form.tagsLimit')}</p>
      </fieldset>

      <DialogFooter>
        <Button
          variant="secondary"
          onClick={() => {
            onOpenChange(false);
          }}
        >
          {t('dreams.form.cancel')}
        </Button>
        <Button type="submit" loading={pending}>
          {editing ? t('dreams.form.save') : t('dreams.form.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}
