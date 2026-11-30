import { HOME_CARD_IDS, type HomeCard } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, IconButton, Switch, cn } from '@cupula/ui';
import { ArrowDown, ArrowUp, GripVertical, RotateCcw } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import { HOME_CARD_META } from './home-card-meta.tsx';

export interface HomeEditorProps {
  readonly cards: readonly HomeCard[];
  readonly saving?: boolean;
  readonly onDone: (cards: readonly HomeCard[]) => void;
  readonly onCancel: () => void;
}

const DEFAULT_CARDS: readonly HomeCard[] = HOME_CARD_IDS.map((id) => ({ id, visible: true }));

export function HomeEditor({ cards, saving = false, onDone, onCancel }: HomeEditorProps) {
  const t = useT();
  const [draft, setDraft] = useState<readonly HomeCard[]>(cards);
  const [announcement, setAnnouncement] = useState('');
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const transferOf = (event: DragEvent<HTMLElement>) =>
    (event as unknown as { dataTransfer?: DataTransfer }).dataTransfer;

  const titleOf = (id: HomeCard['id']) => t(HOME_CARD_META[id].title);

  const moveTo = (from: number, to: number) => {
    if (from === to) return;
    const next = [...draft];
    const [moved] = next.splice(from, 1);
    if (moved === undefined) return;
    next.splice(to, 0, moved);
    setDraft(next);
    setAnnouncement(
      t('home.editor.moved', {
        title: titleOf(moved.id),
        position: to + 1,
        total: next.length,
        visible: next.filter((card) => card.visible).length,
      }),
    );
  };

  const toggle = (index: number, visible: boolean) => {
    const next = draft.map((card, position) => (position === index ? { ...card, visible } : card));
    const card = next[index];
    if (card === undefined) return;
    setDraft(next);
    setAnnouncement(
      visible
        ? t('home.editor.shown', {
            title: titleOf(card.id),
            visible: next.filter((item) => item.visible).length,
          })
        : t('home.editor.hidden', {
            title: titleOf(card.id),
            visible: next.filter((item) => item.visible).length,
          }),
    );
  };

  const restore = () => {
    setDraft(DEFAULT_CARDS);
    setAnnouncement(t('home.editor.restored', { visible: DEFAULT_CARDS.length }));
  };

  const drop = (event: DragEvent<HTMLLIElement>, index: number) => {
    event.preventDefault();
    if (dragIndex !== null) moveTo(dragIndex, index);
    setDragIndex(null);
  };

  return (
    <section
      aria-label={t('home.editor.title')}
      className="mx-auto grid w-full max-w-[760px] gap-4"
    >
      <p className="text-sm text-ink-2">{t('home.editor.hint')}</p>
      <p role="status" aria-live="polite" className="text-sm font-medium text-ink">
        {announcement}
      </p>
      <ol className="overflow-hidden rounded-lg border border-line bg-surface">
        {draft.map((card, index) => {
          const meta = HOME_CARD_META[card.id];
          const Icon = meta.icon;
          const title = titleOf(card.id);
          return (
            <li
              key={card.id}
              data-card-id={card.id}
              onDragOver={(event) => {
                event.preventDefault();
                const transfer = transferOf(event);
                if (transfer !== undefined) transfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                drop(event, index);
              }}
              className={cn(
                'flex min-w-0 items-center gap-2 border-b border-line px-2 py-1.5 last:border-b-0',
                'first:rounded-t-lg last:rounded-b-lg',
                dragIndex === index && 'bg-surface-2',
              )}
            >
              <IconButton
                label={t('home.editor.handle', { title })}
                aria-roledescription={t('home.editor.handleRole')}
                variant="ghost"
                size="sm"
                draggable
                className="cursor-grab active:cursor-grabbing"
                onDragStart={(event) => {
                  setDragIndex(index);
                  const transfer = transferOf(event);
                  if (transfer !== undefined) {
                    transfer.effectAllowed = 'move';
                    transfer.setData('text/plain', card.id);
                  }
                }}
                onDragEnd={() => {
                  setDragIndex(null);
                }}
              >
                <GripVertical aria-hidden="true" />
              </IconButton>
              <span
                aria-hidden="true"
                className="grid size-7 shrink-0 place-items-center rounded-[9px] bg-area-soft text-area-deep"
              >
                <Icon className="size-[18px]" />
              </span>
              <span className="grid min-w-0 flex-1">
                <span className="truncate text-sm font-medium text-ink">{title}</span>
                {meta.note === undefined ? null : (
                  <span className="text-2xs text-ink-3">{t(meta.note)}</span>
                )}
              </span>
              <label className="flex shrink-0 items-center gap-2 text-xs text-ink-2">
                <Switch
                  size="sm"
                  checked={card.visible}
                  aria-label={t('home.editor.showCard', { title })}
                  onCheckedChange={(checked) => {
                    toggle(index, checked);
                  }}
                />
                <span aria-hidden="true">{t('home.editor.show')}</span>
              </label>
              <span className="flex shrink-0 items-center gap-1">
                <IconButton
                  label={t('home.editor.up', { title })}
                  variant="ghost"
                  size="sm"
                  disabled={index === 0}
                  onClick={() => {
                    moveTo(index, index - 1);
                  }}
                >
                  <ArrowUp aria-hidden="true" />
                </IconButton>
                <IconButton
                  label={t('home.editor.down', { title })}
                  variant="ghost"
                  size="sm"
                  disabled={index === draft.length - 1}
                  onClick={() => {
                    moveTo(index, index + 1);
                  }}
                >
                  <ArrowDown aria-hidden="true" />
                </IconButton>
              </span>
            </li>
          );
        })}
      </ol>
      <div className="flex flex-wrap items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          iconStart={<RotateCcw aria-hidden="true" />}
          onClick={restore}
        >
          {t('home.editor.restore')}
        </Button>
        <div className="ml-auto flex flex-wrap items-center gap-2">
          <Button type="button" variant="secondary" onClick={onCancel}>
            {t('home.editor.cancel')}
          </Button>
          <Button
            type="button"
            loading={saving}
            onClick={() => {
              onDone(draft);
            }}
          >
            {t('home.editor.done')}
          </Button>
        </div>
      </div>
    </section>
  );
}
