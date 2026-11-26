import type { DreamBoardDetail, DreamBoardItem, DreamGeometry } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  useDreamBoard,
  useRemoveDreamBoardItem,
  useSaveDreamBoardLayout,
} from '../../../api/dream-board-hooks.ts';
import { useErrorToast } from '../../../api/feedback.ts';
import { canvasAnnouncement, type CanvasAnnouncement } from './canvas-announce.ts';
import {
  createCanvasHistory,
  diffLayout,
  sameLayout,
  saveCanvasStep,
  type CanvasHistory,
} from './canvas-history.ts';
import {
  centeredGeometry,
  clampGeometry,
  moveGeometry,
  resizeGeometry,
  rotateGeometry,
  viewCenter,
  type ViewTransform,
} from './canvas-geometry.ts';
import { undoLatestActivity } from '../dream-undo.ts';

const SAVE_DEBOUNCE_MS = 400;
const FALLBACK_VIEWPORT = { width: 1_280, height: 700 };

export interface CanvasController {
  readonly items: readonly DreamBoardItem[];
  readonly selectedIds: readonly string[];
  readonly canUndo: boolean;
  readonly canRedo: boolean;
  readonly readOnly: boolean;
  readonly announcement: string | null;
  readonly transform: ViewTransform;
  select(id: string, additive: boolean): void;
  clearSelection(): void;
  commit(id: string, geometry: DreamGeometry): void;
  nudge(dx: number, dy: number): void;
  rotate(degrees: number): void;
  resize(factor: number): void;
  bringForward(id: string): void;
  sendBack(id: string): void;
  removeSelected(): void;
  undo(): void;
  redo(): void;
  setZoom(zoom: number): void;
  setPan(pan: { readonly x: number; readonly y: number }): void;
  setViewport?(size: { readonly width: number; readonly height: number }): void;
  nextGeometry(size: {
    readonly width: number;
    readonly height: number;
  }): DreamGeometry & { readonly x: number; readonly y: number };
  announce(action: CanvasAnnouncement): void;
}

export function useCanvasController(
  board: DreamBoardDetail | null,
  readOnly: boolean,
): CanvasController {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const save = useSaveDreamBoardLayout();
  const remove = useRemoveDreamBoardItem();
  const boardId = board?.id ?? '';
  const live = useDreamBoard(boardId, boardId !== '');
  const historyRef = useRef<CanvasHistory>(createCanvasHistory());
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const latestRef = useRef<readonly DreamBoardItem[]>([]);
  const baselineRef = useRef<readonly DreamBoardItem[]>([]);
  const knownIdsRef = useRef<Set<string>>(new Set());
  const initializedRef = useRef(false);
  const resetRequestedRef = useRef(false);
  const viewportRef = useRef({ ...FALLBACK_VIEWPORT });
  const revisionRef = useRef(board?.layoutRevision ?? 0);
  const [items, setItems] = useState<readonly DreamBoardItem[]>(board?.items ?? []);
  const [selectedIds, setSelectedIds] = useState<readonly string[]>([]);
  const [flags, setFlags] = useState({ canUndo: false, canRedo: false });
  const [announcement, setAnnouncement] = useState<string | null>(null);
  const [transform, setTransform] = useState<ViewTransform>({ zoom: 1, pan: { x: 0, y: 0 } });
  const itemsRef = useRef<readonly DreamBoardItem[]>(items);
  const selectedRef = useRef<readonly string[]>(selectedIds);
  const transformRef = useRef<ViewTransform>(transform);

  revisionRef.current = board?.layoutRevision ?? revisionRef.current;
  itemsRef.current = items;
  selectedRef.current = selectedIds;
  transformRef.current = transform;

  useEffect(() => {
    historyRef.current.clear();
    baselineRef.current = [];
    knownIdsRef.current = new Set();
    initializedRef.current = false;
    resetRequestedRef.current = false;
    setSelectedIds([]);
    selectedRef.current = [];
    setFlags({ canUndo: false, canRedo: false });
    setAnnouncement(null);
    setTransform({ zoom: 1, pan: { x: 0, y: 0 } });
    return () => {
      historyRef.current.clear();
      if (timerRef.current !== null) clearTimeout(timerRef.current);
    };
  }, [boardId]);

  const syncFlags = useCallback(() => {
    setFlags({ canUndo: historyRef.current.canUndo, canRedo: historyRef.current.canRedo });
  }, []);

  const reanchor = useCallback((snapshot: readonly DreamBoardItem[]) => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    latestRef.current = snapshot;
    historyRef.current.reset(snapshot);
    baselineRef.current = snapshot;
    itemsRef.current = snapshot;
    setItems(snapshot);
    setFlags({ canUndo: false, canRedo: false });
  }, []);

  const announce = useCallback(
    (action: CanvasAnnouncement) => {
      const text = canvasAnnouncement(action, t);
      if (text !== null) setAnnouncement(text);
    },
    [t],
  );

  const flush = useCallback(() => {
    if (timerRef.current !== null) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    const before = baselineRef.current;
    const next = latestRef.current;
    void (async () => {
      try {
        const result = await saveCanvasStep(
          {
            save: (input) => save.mutateAsync({ id: boardId, input }),
            reload: () => live.refetch(),
            onConflict: () => {
              resetRequestedRef.current = true;
              historyRef.current.clear();
              setFlags({ canUndo: false, canRedo: false });
              toast({ tone: 'warning', title: t('dreamCanvas.conflict') });
            },
          },
          before,
          next,
          revisionRef.current,
        );
        if (result === 'saved') baselineRef.current = next;
      } catch (error) {
        notifyError(error, t('dreamCanvas.layoutFailed'));
      }
    })();
  }, [boardId, live, notifyError, save, t, toast]);

  const schedulePersist = useCallback(
    (next: readonly DreamBoardItem[]) => {
      latestRef.current = next;
      if (diffLayout(baselineRef.current, next).length === 0) return;
      if (timerRef.current !== null) clearTimeout(timerRef.current);
      timerRef.current = setTimeout(() => {
        flush();
      }, SAVE_DEBOUNCE_MS);
    },
    [flush],
  );
  const persistRef = useRef(schedulePersist);
  persistRef.current = schedulePersist;

  useEffect(() => {
    if (board === null) return;
    const incoming = board.items;
    if (!initializedRef.current) {
      initializedRef.current = true;
      for (const item of incoming) knownIdsRef.current.add(item.id);
      reanchor(incoming);
      return;
    }
    const fresh = incoming.filter((item) => !knownIdsRef.current.has(item.id));
    for (const item of incoming) knownIdsRef.current.add(item.id);
    const echo = sameLayout(itemsRef.current, incoming);
    if (echo && fresh.length === 0 && !resetRequestedRef.current) {
      baselineRef.current = incoming;
      return;
    }
    resetRequestedRef.current = false;
    reanchor(incoming);
    if (fresh.length === 0 || readOnly) return;
    const center = viewCenter(viewportRef.current, transformRef.current);
    const freshIds = new Set(fresh.map((item) => item.id));
    let top = incoming.reduce(
      (highest, item) => (freshIds.has(item.id) ? highest : Math.max(highest, item.z)),
      0,
    );
    const placed = incoming.map((item) => {
      if (!freshIds.has(item.id)) return item;
      top = Math.max(item.z, top + 1);
      return {
        ...item,
        ...clampGeometry({
          ...centeredGeometry(item, center),
          width: item.width,
          height: item.height,
          rotation: item.rotation,
          z: top,
        }),
      };
    });
    itemsRef.current = placed;
    setItems(placed);
    persistRef.current(placed);
  }, [board, readOnly, reanchor]);

  const apply = useCallback(
    (next: readonly DreamBoardItem[], action: CanvasAnnouncement) => {
      if (readOnly) return;
      itemsRef.current = next;
      historyRef.current.commit(next);
      setItems(next);
      syncFlags();
      announce(action);
      schedulePersist(next);
    },
    [announce, readOnly, schedulePersist, syncFlags],
  );

  const withSelected = useCallback(
    (change: (item: DreamBoardItem) => DreamBoardItem): readonly DreamBoardItem[] =>
      itemsRef.current.map((item) => (selectedRef.current.includes(item.id) ? change(item) : item)),
    [],
  );

  const select = useCallback(
    (id: string, additive: boolean) => {
      if (readOnly) return;
      const current = selectedRef.current;
      const next = !additive
        ? [id]
        : current.includes(id)
          ? current.filter((entry) => entry !== id)
          : [...current, id];
      selectedRef.current = next;
      setSelectedIds(next);
    },
    [readOnly],
  );

  const commit = useCallback(
    (id: string, geometry: DreamGeometry) => {
      const current = itemsRef.current.find((item) => item.id === id);
      if (current === undefined) return;
      apply(
        itemsRef.current.map((item) => (item.id === id ? { ...item, ...geometry } : item)),
        { type: 'move' },
      );
    },
    [apply],
  );

  const nudge = useCallback(
    (dx: number, dy: number) => {
      apply(
        withSelected((item) => ({ ...item, ...moveGeometry(item, dx, dy) })),
        {
          type: 'move',
        },
      );
    },
    [apply, withSelected],
  );

  const rotate = useCallback(
    (degrees: number) => {
      apply(
        withSelected((item) => ({ ...item, ...rotateGeometry(item, degrees) })),
        {
          type: 'rotate',
          degrees,
        },
      );
    },
    [apply, withSelected],
  );

  const resize = useCallback(
    (factor: number) => {
      apply(
        withSelected((item) => ({ ...item, ...resizeGeometry(item, factor) })),
        {
          type: 'resize',
        },
      );
    },
    [apply, withSelected],
  );

  const bringForward = useCallback(
    (id: string) => {
      const top = Math.max(...itemsRef.current.map((item) => item.z), 0);
      apply(
        itemsRef.current.map((item) => (item.id === id ? { ...item, z: top + 1 } : item)),
        { type: 'layer' },
      );
    },
    [apply],
  );

  const sendBack = useCallback(
    (id: string) => {
      const bottom = Math.min(...itemsRef.current.map((item) => item.z), 0);
      apply(
        itemsRef.current.map((item) => (item.id === id ? { ...item, z: bottom - 1 } : item)),
        { type: 'layer' },
      );
    },
    [apply],
  );

  const removeOnServer = useCallback(
    (ids: readonly string[]) => {
      for (const itemId of ids) {
        remove.mutate(
          { id: boardId, itemId },
          {
            onError: (error) => {
              notifyError(error, t('dreamCanvas.deleteFailed'));
            },
          },
        );
      }
    },
    [boardId, notifyError, remove, t],
  );

  const removeSelected = useCallback(() => {
    if (readOnly) return;
    const targets = itemsRef.current.filter((item) => selectedRef.current.includes(item.id));
    if (targets.length === 0) return;
    const remaining = itemsRef.current.filter((item) => !selectedRef.current.includes(item.id));
    const ids = targets.map((item) => item.id);
    itemsRef.current = remaining;
    historyRef.current.commit(remaining, ids);
    setItems(remaining);
    selectedRef.current = [];
    setSelectedIds([]);
    syncFlags();
    announce({ type: 'delete' });
    removeOnServer(ids);
  }, [announce, readOnly, removeOnServer, syncFlags]);

  const undo = useCallback(() => {
    if (readOnly) return;
    const step = historyRef.current.undo();
    if (step === null) {
      announce({ type: 'undo' });
      return;
    }
    itemsRef.current = step.items;
    setItems(step.items);
    selectedRef.current = [];
    setSelectedIds([]);
    syncFlags();
    announce({ type: 'undo' });
    if (step.deletions.length > 0) {
      void (async () => {
        try {
          for (const itemId of step.deletions) {
            await undoLatestActivity(['dream_board_item_delete'], itemId);
          }
          await live.refetch();
        } catch (error) {
          notifyError(error, t('dreamCanvas.deleteFailed'));
        }
      })();
      return;
    }
    schedulePersist(step.items);
  }, [announce, live, notifyError, readOnly, schedulePersist, syncFlags, t]);

  const redo = useCallback(() => {
    if (readOnly) return;
    const step = historyRef.current.redo();
    if (step === null) {
      announce({ type: 'redo' });
      return;
    }
    itemsRef.current = step.items;
    setItems(step.items);
    selectedRef.current = [];
    setSelectedIds([]);
    syncFlags();
    announce({ type: 'redo' });
    if (step.deletions.length > 0) {
      removeOnServer(step.deletions);
      return;
    }
    schedulePersist(step.items);
  }, [announce, readOnly, removeOnServer, schedulePersist, syncFlags]);

  const setZoom = useCallback((zoom: number) => {
    setTransform((current) => ({ ...current, zoom }));
  }, []);

  const setPan = useCallback((pan: { readonly x: number; readonly y: number }) => {
    setTransform((current) => ({ ...current, pan }));
  }, []);

  const nextGeometry = useCallback(
    (size: { readonly width: number; readonly height: number }): DreamGeometry => {
      const center = viewCenter(viewportRef.current, transformRef.current);
      const z = itemsRef.current.reduce((top, item) => Math.max(top, item.z + 1), 0);
      return {
        ...centeredGeometry(size, center),
        width: size.width,
        height: size.height,
        rotation: 0,
        z,
      };
    },
    [],
  );

  const setViewport = useCallback((size: { readonly width: number; readonly height: number }) => {
    viewportRef.current = { width: size.width, height: size.height };
  }, []);

  const clearSelection = useCallback(() => {
    selectedRef.current = [];
    setSelectedIds([]);
    announce({ type: 'deselect' });
  }, [announce]);

  return {
    items,
    selectedIds,
    canUndo: flags.canUndo,
    canRedo: flags.canRedo,
    readOnly,
    announcement,
    transform,
    select,
    clearSelection,
    commit,
    nudge,
    rotate,
    resize,
    bringForward,
    sendBack,
    removeSelected,
    undo,
    redo,
    setZoom,
    setPan,
    setViewport,
    nextGeometry,
    announce,
  };
}
