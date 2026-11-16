import type { AgendaOccurrence } from '@cupula/contracts';
import { FORMAT_LOCALE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { useToast } from '@cupula/ui';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import type { OccurrenceChange, OccurrenceRef } from './fullcalendar-adapter.tsx';

/**
 * Arrastar e redimensionar na grade de horários (contrato da fase 2, seções 2.8, 2.10, 7.6,
 * 7.7 e 9.4/D3).
 *
 * O gesto em si é do FullCalendar (o adaptador da D1 só repassa `eventDrop`/`eventResize`
 * como dados). Este módulo é a **política** do gesto:
 *
 * - um gesto por vez: enquanto uma escrita está no ar, o próximo é revertido e não vira
 *   gravação (evita duas escritas concorrentes na mesma série);
 * - só evento se move: tarefa, rotina e lembrete são itens de leitura na grade, e a tela
 *   explica isso em vez de gravar qualquer coisa;
 * - **409 não tem diálogo** (2.8): descarta o gesto, a casca recarrega a janela e o aviso
 *   diz que o evento mudou em outra aba. Não há texto digitado a perder;
 * - série assume **"só este"** (decisão 11 do dono, pergunta 8): quem decide o escopo é a
 *   casca, que conhece a regra, e o retorno diz se foi só a ocorrência. O toast então
 *   oferece **desfazer** e explica como alterar a série toda;
 * - `aria-live` anuncia onde o evento ficou ("Dentista movido para terça-feira, 10:00"), que
 *   é o que a 7.6 pede depois de arrastar.
 *
 * Nenhuma chamada de API mora aqui: `onMove` é da casca, que liga o gesto ao hook
 * `useMoveEvent`. É por isso que a visão de semana e a de dia compartilham o mesmo hook.
 */

/** Pedido de mudança de horário vindo de um gesto na grade. */
export interface MoveRequest {
  readonly occurrence: AgendaOccurrence;
  /** Novo início, em milissegundos UTC. */
  readonly start: number;
  /** Novo fim, em milissegundos UTC. */
  readonly end: number;
  readonly allDay: boolean;
}

/**
 * O que a casca fez com o gesto:
 * - `moved` com `scope: 'this'` avisa que só a ocorrência mudou e oferece desfazer;
 * - `moved` com `scope: 'all'` é evento único ou série inteira (toast simples);
 * - `conflict` é o `409` de revisão (2.8): o gesto é descartado;
 * - `failed` é qualquer outra falha, que sobe como erro genérico.
 */
export type MoveResult =
  | {
      readonly status: 'moved';
      readonly scope: 'this' | 'all';
      /** Desfaz a escrita (segunda escrita com a revisão atual). */
      readonly undo?: (() => Promise<void>) | undefined;
    }
  | { readonly status: 'conflict' }
  | { readonly status: 'failed'; readonly error: unknown };

export type MoveHandler = (request: MoveRequest) => Promise<MoveResult>;

/** A ocorrência do feed que corresponde à referência que o FullCalendar devolveu. */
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
    // Fuso ausente nesta base tz (6.2): o anúncio continua legível em UTC.
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, { ...options, timeZone: 'UTC' });
  }
  whenFormatters.set(timeZone, formatter);
  return formatter;
}

/** "terça-feira, 10:00" — o destino do evento, para o anúncio e o toast (7.6). */
export function movedWhenLabel(instant: number, timeZone: string): string {
  return whenFormatter(timeZone).format(new Date(instant));
}

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

/** "13:30" — só a hora, para o anúncio de duração (QA-2-17). */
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

/* ------------------------------------------------------------------------------------------------
 * Teclado, toque e movimento reduzido
 * ---------------------------------------------------------------------------------------------- */

/** Ponteiro fino (mouse/caneta): é onde arrastar e redimensionar existem (7.7). */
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

/* ------------------------------------------------------------------------------------------------
 * O hook
 * ---------------------------------------------------------------------------------------------- */

export interface CalendarDragOptions {
  /** Itens da janela visível: é deles que sai a ocorrência do gesto. */
  readonly items: readonly AgendaOccurrence[];
  /** Fuso do usuário, para o anúncio do novo horário. */
  readonly timeZone: string;
  /** Escrita do movimento, ligada pela casca ao `useMoveEvent`. Sem ela não há gesto. */
  readonly onMove?: MoveHandler | undefined;
  /** Falso desliga o gesto (teste, tela sem edição). */
  readonly allowDrag?: boolean | undefined;
}

export interface CalendarDrag {
  /** O FullCalendar só aceita `editable` quando há comando por ponteiro fino e escrita. */
  readonly editable: boolean;
  /** Há uma escrita de movimento no ar. */
  readonly pending: boolean;
  /** Texto do `aria-live` do gesto: onde o evento ficou, ou que ele foi descartado. */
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
        // Tarefa, rotina e lembrete só aparecem na grade: mover não teria onde gravar.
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
            // QA-2-17: redimensionar não move o início; o anúncio diz o que mudou (a
            // duração), em vez de repetir "movido para" o mesmo horário.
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
              // Série: o aviso é discreto e diz como mudar a série toda (pergunta 8).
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

          // 2.8: descarta o gesto — a grade volta ao que o servidor tem.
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
