import type {
  Dream,
  DreamBoardDetail,
  DreamBoardItem,
  DreamCredit,
  DreamLicense,
  DreamTextStyle,
} from '@cupula/contracts';
import type { MessageKey, Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
  IconButton,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { MoreVertical } from 'lucide-react';
import { useState, type DragEvent } from 'react';
import {
  useMoveDreamBoardItemMosaic,
  useRemoveDreamBoardItem,
} from '../../api/dream-board-hooks.ts';
import { dreamKeys } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { DeleteDreamDialog } from './delete-dialog.tsx';
import { DreamCardMenu } from './dream-card-menu.tsx';
import { dreamFileSrc, DreamStatusBadge, dreamStatusLabel, horizonLabel } from './dream-format.tsx';
import { DreamProgress } from './dream-progress.tsx';
import { DreamSuggestion } from './dream-suggestion.tsx';
import { undoLatestActivity } from './dream-undo.ts';

export interface BoardMosaicProps {
  readonly board: DreamBoardDetail;
}

type MoveTarget = 'top' | 'up' | 'down' | 'end';

const LICENSE_KEY = {
  cc0: 'dreamImage.license.cc0',
  by: 'dreamImage.license.by',
  'by-sa': 'dreamImage.license.bySa',
} as const satisfies Record<DreamLicense, MessageKey>;

const TEXT_STYLE_KEY = {
  title: 'dreamImage.mosaic.textTitle',
  phrase: 'dreamImage.mosaic.textPhrase',
} as const satisfies Record<DreamTextStyle, MessageKey>;

function sortItems(items: readonly DreamBoardItem[]): DreamBoardItem[] {
  return [...items].sort((a, b) => a.mosaicPosition - b.mosaicPosition || a.id.localeCompare(b.id));
}

function licenseLabel(t: Translate, credit: DreamCredit): string {
  const base = t(LICENSE_KEY[credit.license]);
  if (credit.license === 'cc0' || credit.licenseVersion === null) return base;
  return `${base} ${credit.licenseVersion}`;
}

function itemLabel(t: Translate, item: DreamBoardItem, dream: Dream | undefined): string {
  if (item.kind === 'text') {
    return `${item.text}, ${t(TEXT_STYLE_KEY[item.textStyle])}`;
  }
  if (item.kind === 'image') {
    const credit = item.credit;
    if (credit === null) return t('dreamImage.mosaic.imageLabel');
    const author = credit.creator === null ? t('dreamImage.credit.noCreator') : credit.creator;
    return `${t('dreamImage.mosaic.imageLabel')}, ${t('dreamImage.credit.line', {
      creator: author,
      license: licenseLabel(t, credit),
    })}`;
  }
  if (dream === undefined) return t('dreamImage.mosaic.dreamLabel');
  const progress = dream.progress[0];
  return [
    dream.title,
    t('dreamImage.mosaic.dreamLabel'),
    dreamStatusLabel(t, dream.status),
    ...(progress === undefined ? [] : [progress.label]),
    horizonLabel(dream.horizon, t),
    ...(dream.realizedSuggestion === null ? [] : [t('dreams.suggestion.ask')]),
  ]
    .filter((part) => part !== '')
    .join(', ');
}

function itemTitle(t: Translate, item: DreamBoardItem, dream: Dream | undefined): string {
  if (item.kind === 'text') return item.text;
  if (item.kind === 'image') return t('dreamImage.mosaic.imageLabel');
  return dream?.title ?? t('dreamImage.mosaic.dreamLabel');
}

function beforeIdFor(
  items: readonly DreamBoardItem[],
  itemId: string,
  target: MoveTarget,
): string | null | undefined {
  const index = items.findIndex((item) => item.id === itemId);
  if (index < 0) return undefined;
  if (target === 'top') return index === 0 ? undefined : (items[0]?.id ?? null);
  if (target === 'up') return index === 0 ? undefined : (items[index - 1]?.id ?? null);
  if (target === 'down') {
    if (index === items.length - 1) return undefined;
    return items[index + 2]?.id ?? null;
  }
  return index === items.length - 1 ? undefined : null;
}

interface MosaicMenuProps {
  readonly item: DreamBoardItem;
  readonly dream?: Dream | undefined;
  readonly onMove: () => void;
  readonly onRemove: () => void;
  readonly onDelete: () => void;
}

function MosaicMenu({ item, dream, onMove, onRemove, onDelete }: MosaicMenuProps) {
  const t = useT();
  const title = itemTitle(t, item, dream);
  if (item.kind === 'dream' && dream !== undefined) {
    return (
      <DreamCardMenu
        dream={dream}
        label={t('dreamImage.mosaic.menu', { title })}
        onMove={onMove}
        onRemoveFromBoard={onRemove}
      />
    );
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <IconButton label={t('dreamImage.mosaic.menu', { title })} size="sm" variant="secondary">
          <MoreVertical aria-hidden="true" />
        </IconButton>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end">
        <DropdownMenuItem onSelect={onMove}>{t('dreamImage.mosaic.moveTo')}</DropdownMenuItem>
        <DropdownMenuItem onSelect={onRemove}>
          {t('dreamImage.mosaic.removeFromBoard')}
        </DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuItem tone="danger" onSelect={onDelete}>
          {t('dreamImage.mosaic.delete')}
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function DreamCardBody({ dream }: { readonly dream: Dream }) {
  const t = useT();
  const src = dreamFileSrc(dream.image?.thumbFileId ?? null);
  const progress = dream.progress[0];
  return (
    <>
      {src === undefined ? null : (
        <img
          src={src}
          alt={t('dreams.detail.imageAlt', { title: dream.title })}
          className="aspect-[4/3] w-full rounded-md object-cover"
        />
      )}
      <div className="grid grid-cols-1 gap-1">
        <h2 className="font-display text-base leading-snug font-medium text-ink [overflow-wrap:anywhere]">
          <bdi>{dream.title}</bdi>
        </h2>
        {dream.phrase === null ? null : (
          <p className="line-clamp-3 text-sm text-pretty text-ink-2">
            <bdi>{dream.phrase}</bdi>
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-1.5 text-xs text-ink-3">
          <DreamStatusBadge status={dream.status} />
          <bdi>{horizonLabel(dream.horizon, t)}</bdi>
        </p>
        {progress === undefined ? null : <DreamProgress progress={progress} />}
      </div>
      <DreamSuggestion dream={dream} />
    </>
  );
}

interface MosaicCardProps {
  readonly item: DreamBoardItem;
  readonly dream?: Dream | undefined;
  readonly dragging: boolean;
  readonly onMove: () => void;
  readonly onRemove: () => void;
  readonly onDelete: () => void;
  readonly onDragStart: () => void;
  readonly onDragOver: (event: DragEvent<HTMLElement>) => void;
  readonly onDrop: () => void;
  readonly onDragEnd: () => void;
}

function MosaicCard({
  item,
  dream,
  dragging,
  onMove,
  onRemove,
  onDelete,
  onDragStart,
  onDragOver,
  onDrop,
  onDragEnd,
}: MosaicCardProps) {
  const t = useT();
  const label = itemLabel(t, item, dream);
  return (
    <article
      tabIndex={0}
      aria-label={label}
      draggable
      onDragStart={(event) => {
        event.dataTransfer.setData('text/plain', item.id);
        event.dataTransfer.effectAllowed = 'move';
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={(event) => {
        event.preventDefault();
        onDrop();
      }}
      className={`grid gap-2 rounded-lg border border-line bg-surface p-2 shadow-1 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action ${
        dragging ? 'opacity-60' : ''
      }`}
    >
      <div className="flex items-start justify-between gap-1">
        <span aria-hidden="true" className="text-xs text-ink-3">
          {item.kind === 'dream' ? t('dreamImage.mosaic.dreamLabel') : null}
        </span>
        <MosaicMenu
          item={item}
          dream={dream}
          onMove={onMove}
          onRemove={onRemove}
          onDelete={onDelete}
        />
      </div>
      {item.kind === 'dream' && dream !== undefined ? <DreamCardBody dream={dream} /> : null}
      {item.kind === 'text' ? (
        item.textStyle === 'title' ? (
          <p className="px-2 py-3 font-display text-xl leading-snug font-semibold text-ink">
            <bdi>{item.text}</bdi>
          </p>
        ) : (
          <p className="px-2 py-3 font-display text-base italic leading-snug text-ink-2">
            <bdi>{item.text}</bdi>
          </p>
        )
      ) : null}
      {item.kind === 'image' ? (
        <img
          src={dreamFileSrc(item.image.thumbFileId)}
          alt={t('dreamImage.mosaic.imageLabel')}
          className="aspect-[4/3] w-full rounded-md object-cover"
        />
      ) : null}
    </article>
  );
}

export function BoardMosaic({ board }: BoardMosaicProps) {
  const t = useT();
  const client = useQueryClient();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const move = useMoveDreamBoardItemMosaic();
  const remove = useRemoveDreamBoardItem();
  const [movingItem, setMovingItem] = useState<DreamBoardItem | null>(null);
  const [deleting, setDeleting] = useState<Dream | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const items = sortItems(board.items);
  const dreamsById = new Map(board.dreams.map((dream) => [dream.id, dream]));

  const announceMove = (itemId: string, beforeId: string | null) => {
    move.mutate(
      {
        id: board.id,
        itemId,
        input: { beforeId, layoutRevision: board.layoutRevision },
      },
      {
        onSuccess: () => {
          setMovingItem(null);
          setAnnouncement(t('dreamImage.mosaic.moved'));
          toast({
            tone: 'success',
            title: t('dreamImage.mosaic.moved'),
            action: {
              label: t('dreamImage.mosaic.undo'),
              altText: t('dreamImage.mosaic.undoAlt'),
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await undoLatestActivity(['dream_board_mosaic'], board.id);
                    if (!restored) {
                      toast({ tone: 'danger', title: t('dreamImage.mosaic.undoFailed') });
                      return;
                    }
                    await client.invalidateQueries({ queryKey: dreamKeys.board(board.id) });
                    toast({ tone: 'success', title: t('dreamImage.mosaic.undone') });
                  } catch (error) {
                    notifyError(error, t('dreamImage.mosaic.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('dreamImage.mosaic.moveFailed'));
        },
      },
    );
  };

  const moveTo = (itemId: string, target: MoveTarget) => {
    const beforeId = beforeIdFor(items, itemId, target);
    if (beforeId === undefined) {
      setMovingItem(null);
      return;
    }
    announceMove(itemId, beforeId);
  };

  const takeFromBoard = (item: DreamBoardItem) => {
    remove.mutate(
      { id: board.id, itemId: item.id },
      {
        onSuccess: () => {
          toast({ tone: 'neutral', title: t('dreamImage.mosaic.removed') });
        },
        onError: (error) => {
          notifyError(error, t('dreamImage.mosaic.removeFailed'));
        },
      },
    );
  };

  const removeOrDelete = (item: DreamBoardItem, dream: Dream | undefined) => {
    if (item.kind === 'dream' && dream !== undefined) {
      setDeleting(dream);
      return;
    }
    takeFromBoard(item);
  };

  return (
    <section aria-label={t('dreams.mosaic.regionLabel')} className="grid gap-3">
      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>
      <ol aria-label={t('dreamImage.mosaic.listLabel')} className="columns-2 gap-4 lg:columns-4">
        {items.map((item) => {
          const dream = item.kind === 'dream' ? dreamsById.get(item.dreamId) : undefined;
          return (
            <li key={item.id} className="mb-4 break-inside-avoid">
              <MosaicCard
                item={item}
                dream={dream}
                dragging={draggingId === item.id}
                onMove={() => {
                  setMovingItem(item);
                }}
                onRemove={() => {
                  takeFromBoard(item);
                }}
                onDelete={() => {
                  removeOrDelete(item, dream);
                }}
                onDragStart={() => {
                  setDraggingId(item.id);
                }}
                onDragOver={(event) => {
                  if (draggingId !== null && draggingId !== item.id) {
                    event.preventDefault();
                    event.dataTransfer.dropEffect = 'move';
                  }
                }}
                onDrop={() => {
                  if (draggingId !== null && draggingId !== item.id) {
                    announceMove(draggingId, item.id);
                  }
                  setDraggingId(null);
                }}
                onDragEnd={() => {
                  setDraggingId(null);
                }}
              />
            </li>
          );
        })}
      </ol>
      <p className="px-3 text-xs text-ink-3">
        {t('dreamImage.mosaic.end', { count: items.length })}
      </p>

      <Dialog
        open={movingItem !== null}
        onOpenChange={(open) => {
          if (!open) setMovingItem(null);
        }}
      >
        <DialogContent closeLabel={t('common.close')} size="sm">
          <DialogHeader>
            <DialogTitle>
              {movingItem === null
                ? t('dreamImage.mosaic.moveTo')
                : t('dreamImage.mosaic.moveTitle', {
                    title: itemTitle(
                      t,
                      movingItem,
                      dreamsById.get(movingItem.kind === 'dream' ? movingItem.dreamId : ''),
                    ),
                  })}
            </DialogTitle>
          </DialogHeader>
          <div className="grid gap-1.5">
            {(
              [
                ['top', 'dreamImage.mosaic.moveTop'],
                ['up', 'dreamImage.mosaic.moveUp'],
                ['down', 'dreamImage.mosaic.moveDown'],
                ['end', 'dreamImage.mosaic.moveEnd'],
              ] as const
            ).map(([target, key]) => (
              <Button
                key={target}
                variant="secondary"
                onClick={() => {
                  if (movingItem !== null) moveTo(movingItem.id, target);
                }}
              >
                {t(key)}
              </Button>
            ))}
          </div>
        </DialogContent>
      </Dialog>

      {deleting === null ? null : (
        <DeleteDreamDialog
          open
          onOpenChange={(open) => {
            if (!open) setDeleting(null);
          }}
          dream={deleting}
        />
      )}
    </section>
  );
}
