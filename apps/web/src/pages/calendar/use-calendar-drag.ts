import type { AgendaOccurrence } from '@cupula/contracts';
import { FORMAT_LOCALE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import type { OccurrenceChange, OccurrenceRef } from './fullcalendar-adapter.tsx';

export interface MoveRequest {
  readonly occurrence: AgendaOccurrence;
  readonly start: number;
  readonly end: number;
  readonly allDay: boolean;
}

export type MoveResult =
  | {
      readonly status: 'moved';
      readonly scope: 'this' | 'all';
      readonly undo?: (() => Promise<void>) | undefined;
    }
  | { readonly status: 'conflict' }
  | { readonly status: 'failed'; readonly error: unknown };

export type MoveHandler = (request: MoveRequest) => Promise<MoveResult>;

export function occurrenceFromRef(
  ref: OccurrenceRef | null,
  items: readonly AgendaOccurrence[],
): AgendaOccurrence | null {
  if (ref === null) return null;
  return (
    items.find(
      (item) =>
        item.kind === ref.kind && item.id === ref.id && item.occurrenceAt === ref.occurrenceAt,
    ) ?? null
  );
}

const whenFormatters = new Map<string, Intl.DateTimeFormat>();

function whenFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = whenFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  const options: Intl.DateTimeFormatOptions = {
    weekday: 'long',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  };
  try {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, { ...options, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, { ...options, timeZone: 'UTC' });
  }
  whenFormatters.set(timeZone, formatter);
  return formatter;
}

export function movedWhenLabel(instant: number, timeZone: string): string {
  return whenFormatter(timeZone).format(new Date(instant));
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

export function timeOnlyLabel(instant: number, timeZone: string): string {
  const cached = timeFormatters.get(timeZone);
  if (cached !== undefined) return cached.format(new Date(instant));
  let formatter: Intl.DateTimeFormat;
  const options: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  };
  try {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, { ...options, timeZone });
  } catch {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, { ...options, timeZone: 'UTC' });
  }
  timeFormatters.set(timeZone, formatter);
  return formatter.format(new Date(instant));
}

const FINE_POINTER_QUERY = '(any-pointer: fine)';

function matchesQuery(query: string, fallback: boolean): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return fallback;
  return window.matchMedia(query).matches;
}

function useFinePointer(): boolean {
  const [fine, setFine] = useState(() => matchesQuery(FINE_POINTER_QUERY, true));
  useEffect(() => {
    // Ambiente sem `matchMedia` (jsdom, renderização no servidor): fica o ponteiro fino,
    // que é o caminho com gesto — o celular de verdade sempre tem `matchMedia`.
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia(FINE_POINTER_QUERY);
    const update = () => {
      setFine(query.matches);
    };
    update();
    query.addEventListener('change', update);
    return () => {
      query.removeEventListener('change', update);
    };
  }, []);
  return fine;
}

export interface CalendarDragOptions {
  readonly items: readonly AgendaOccurrence[];
  readonly timeZone: string;
  readonly onMove?: MoveHandler | undefined;
  readonly allowDrag?: boolean | undefined;
}

export interface CalendarDrag {
  readonly editable: boolean;
  readonly pending: boolean;
  readonly announcement: string;
  readonly handleChange: (change: OccurrenceChange) => void;
}

export function useCalendarDrag({
  items,
  timeZone,
  onMove,
  allowDrag = true,
}: CalendarDragOptions): CalendarDrag {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const finePointer = useFinePointer();
  const [pending, setPending] = useState(false);
  const [announcement, setAnnouncement] = useState('');
  const busy = useRef(false);

  const editable = allowDrag && finePointer && onMove !== undefined;

  const runUndo = useCallback(
    (undo: () => Promise<void>, occurrence: AgendaOccurrence): void => {
      void (async () => {
        try {
          await undo();
          setAnnouncement(
            t('calendar.timeGrid.drag.undoAnnounce', {
              title: occurrence.title,
              when: movedWhenLabel(occurrence.start, timeZone),
            }),
          );
          toast({
            tone: 'success',
            title: t('calendar.timeGrid.drag.undoDone'),
            description: occurrence.title,
          });
        } catch (error) {
          notifyError(error, t('calendar.timeGrid.drag.undoFailed'));
        }
      })();
    },
    [notifyError, t, timeZone, toast],
  );

  const handleChange = useCallback(
    (change: OccurrenceChange): void => {
      const occurrence = occurrenceFromRef(change.ref, items);
      if (occurrence === null || onMove === undefined) {
        change.revert();
        return;
      }

      if (occurrence.kind !== 'event') {
        change.revert();
        toast({
          tone: 'info',
          title: t('calendar.timeGrid.drag.unsupportedTitle'),
          description: t('calendar.timeGrid.drag.unsupportedDescription'),
        });
        return;
      }

      if (busy.current) {
        change.revert();
        toast({
          tone: 'info',
          title: t('calendar.timeGrid.drag.busyTitle'),
          description: t('calendar.timeGrid.drag.busyDescription'),
        });
        return;
      }

      busy.current = true;
      setPending(true);
      const request: MoveRequest = {
        occurrence,
        start: change.start,
        end: change.end ?? occurrence.end,
        allDay: change.allDay,
      };

      void (async () => {
        try {
          const result = await onMove(request);
          if (result.status === 'moved') {
            const resized = request.start === occurrence.start && request.end !== occurrence.end;
            setAnnouncement(
              resized
                ? t('calendar.timeGrid.drag.resizeAnnounce', {
                    title: occurrence.title,
                    time: timeOnlyLabel(request.end, timeZone),
                  })
                : t('calendar.timeGrid.drag.announce', {
                    title: occurrence.title,
                    when: movedWhenLabel(request.start, timeZone),
                  }),
            );
            const when = movedWhenLabel(request.start, timeZone);
            const undo = result.undo;
            const action =
              undo === undefined
                ? {}
                : {
                    action: {
                      label: t('calendar.timeGrid.drag.undo'),
                      altText: t('calendar.timeGrid.drag.undoAlt', { title: occurrence.title }),
                      onClick: () => {
                        runUndo(undo, occurrence);
                      },
                    },
                  };
            if (result.scope === 'this') {
              toast({
                tone: 'info',
                title: t('calendar.timeGrid.drag.seriesTitle'),
                description: t('calendar.timeGrid.drag.seriesDescription'),
                ...action,
              });
            } else {
              toast({
                tone: 'success',
                title: t('calendar.timeGrid.drag.movedTitle'),
                description: when,
                ...action,
              });
            }
            return;
          }

          change.revert();
          if (result.status === 'conflict') {
            setAnnouncement(t('calendar.timeGrid.drag.conflictAnnounce'));
            toast({
              tone: 'warning',
              title: t('calendar.timeGrid.drag.conflictTitle'),
              description: t('calendar.timeGrid.drag.conflictDescription'),
            });
            return;
          }
          notifyError(result.error, t('calendar.timeGrid.drag.failedTitle'));
        } catch (error) {
          change.revert();
          notifyError(error, t('calendar.timeGrid.drag.failedTitle'));
        } finally {
          busy.current = false;
          setPending(false);
        }
      })();
    },
    [items, notifyError, onMove, runUndo, t, timeZone, toast],
  );

  return { editable, pending, announcement, handleChange };
}
