import type {
  CalendarOptions,
  DateSelectArg,
  DatesSetArg,
  DayCellMountArg,
  EventChangeArg,
  EventClickArg,
  EventInput,
  EventMountArg,
  FormatterInput,
  ViewMountArg,
} from '@fullcalendar/core';
import ptBrLocale from '@fullcalendar/core/locales/pt-br';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';
import FullCalendar from '@fullcalendar/react';
import timeGridPlugin from '@fullcalendar/timegrid';
import type {
  AgendaIconName,
  AgendaKind,
  AgendaOccurrence,
  CalendarPalette,
} from '@cupula/contracts';
import { AGENDA_KINDS } from '@cupula/contracts';
import { useEffect, useLayoutEffect, useRef } from 'react';

/**
 * Adaptador entre o feed da agenda e o FullCalendar 6.1.22 (contrato da fase 2, seções
 * 6.5, 7.2, 7.3 e 7.4).
 *
 * Regra de ouro do contrato: **nenhuma chamada de API aqui**. Este módulo só traduz
 * `AgendaOccurrence` ⇄ `EventInput` e repassa os gestos (janela visível, clique, arrasto,
 * seleção) como dados para quem monta a tela. É por isso que trocar o FullCalendar por
 * visões próprias não toca em API, domínio nem nas telas de tarefa e rotina.
 */

/** Visões do contrato (7.1) mapeadas para as do FullCalendar. */
export const CALENDAR_VIEW_IDS = ['month', 'week', 'day', 'agenda'] as const;
export type CalendarViewId = (typeof CALENDAR_VIEW_IDS)[number];

const FULLCALENDAR_VIEW: Readonly<Record<CalendarViewId, string>> = {
  month: 'dayGridMonth',
  week: 'timeGridWeek',
  day: 'timeGridDay',
  agenda: 'listMonth',
};

/** Plugins MIT que o app usa (7.3); nenhum plugin premium entra. */
export const CALENDAR_PLUGINS = [
  dayGridPlugin,
  timeGridPlugin,
  listPlugin,
  interactionPlugin,
] as const;

/**
 * Localização do calendário (7.3): nomes de mês, dia e "dia inteiro" em português do Brasil.
 * O locale vem do próprio pacote MIT `@fullcalendar/core`, com a versão fixada (6.1.22).
 */
export const CALENDAR_LOCALE = ptBrLocale;

/**
 * Eixo de horas e hora do evento em 24 h. Sem isto o FullCalendar segue o `en-US` do
 * locale e desenha "1 PM" na coluna da semana, que é o oposto do resto do app.
 */
export const CALENDAR_HOUR_FORMAT: FormatterInput = {
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  meridiem: false,
};

/** `weekStartsOn` de Configurações (3.6); valor inválido cai no domingo, sem quebrar a grade. */
export function firstDayOf(weekStartsOn: number): number {
  return Number.isInteger(weekStartsOn) && weekStartsOn >= 0 && weekStartsOn <= 6
    ? weekStartsOn
    : 0;
}

/**
 * Altura da grade (QA-2-02). O contêiner das visões não tem altura própria e o FullCalendar
 * mede o pai: com `height: '100%'` o `.fc` ficava com **0 px** e a grade não aparecia (só a
 * fileira de cabeçalho). `auto` deixa a grade crescer com o conteúdo — os seis dias do mês e
 * as horas do dia — sem depender de altura do pai. O teste do adaptador afirma a opção.
 */
export const CALENDAR_GRID_HEIGHT: NonNullable<CalendarOptions['height']> = 'auto';

/** Referência curta de uma ocorrência: o que sobra do `EventInput` depois do FullCalendar. */
export interface OccurrenceRef {
  readonly kind: AgendaKind;
  readonly id: string;
  readonly occurrenceAt: number;
}

/** Identidade visual que viaja com o evento; a cor sai do token, nunca do dado (2.3). */
export interface AgendaEventProps {
  readonly kind: AgendaKind;
  readonly occurrenceAt: number;
  readonly palette: CalendarPalette;
  readonly icon: AgendaIconName;
  readonly navigable: boolean;
  readonly sourceId: string | null;
}

/**
 * Id do evento no FullCalendar: `kind:id:occurrenceAt` (7.3). A ocorrência é a chave
 * estável do contrato (2.1), então duas ocorrências da mesma série não colidem.
 */
export function occurrenceEventId(occurrence: AgendaOccurrence): string {
  return `${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`;
}

const KIND_SET: ReadonlySet<string> = new Set(AGENDA_KINDS);

/**
 * Desfaz `occurrenceEventId`. Devolve `null` em vez de lançar: o FullCalendar também
 * entrega eventos que não são nossos (seleção em andamento, por exemplo).
 */
export function parseOccurrenceEventId(id: string): OccurrenceRef | null {
  const parts = id.split(':');
  if (parts.length !== 3) return null;

  const kind = parts[0] ?? '';
  const entityId = parts[1] ?? '';
  const rawOccurrenceAt = parts[2] ?? '';

  if (!KIND_SET.has(kind) || entityId === '' || rawOccurrenceAt === '') return null;
  if (!/^\d{1,16}$/.test(rawOccurrenceAt)) return null;

  const occurrenceAt = Number(rawOccurrenceAt);
  if (!Number.isSafeInteger(occurrenceAt)) return null;

  return { kind: kind as AgendaKind, id: entityId, occurrenceAt };
}

const dayFormatters = new Map<string, Intl.DateTimeFormat>();

/**
 * Dia local (`AAAA-MM-DD`) de um instante no fuso do evento. Evento de dia inteiro chega
 * ao front como 00:00 local já convertido para UTC (2.2); mandar o instante cru ao
 * FullCalendar faria o evento andar um dia em UTC−3, que é o defeito clássico de app de
 * calendário.
 */
export function localDay(instant: number, timeZone: string): string {
  let formatter = dayFormatters.get(timeZone);
  if (formatter === undefined) {
    try {
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    } catch {
      // Fuso ausente na base tz desta máquina (6.2): cai para UTC, sem quebrar a grade.
      formatter = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'UTC',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      });
    }
    dayFormatters.set(timeZone, formatter);
  }
  return formatter.format(new Date(instant));
}

const CLASS_PREFIX = 'fc-agenda';

/** Classes por fonte e paleta; a cor vem de `--area-*` no CSS do tema (7.4). */
export function occurrenceClassNames(occurrence: AgendaOccurrence): string[] {
  return [
    `${CLASS_PREFIX}-item`,
    `${CLASS_PREFIX}-${occurrence.kind}`,
    `${CLASS_PREFIX}-palette-${occurrence.palette}`,
    // Texto do usuário no chip: isola a direção para um título com marca bidi (RLO) não
    // inverter o resto do bloco (SEG-2-04). A classe vira CSS do Tailwind, sem `<style>`.
    '[unicode-bidi:isolate]',
  ];
}

/**
 * `AgendaOccurrence` → `EventInput` (7.3). Sem `url`: o clique é tratado pelo app, e link
 * do usuário nunca vira navegação automática (6.3).
 */
export function toEventInput(occurrence: AgendaOccurrence): EventInput {
  const agenda: AgendaEventProps = {
    kind: occurrence.kind,
    occurrenceAt: occurrence.occurrenceAt,
    palette: occurrence.palette,
    icon: occurrence.icon,
    navigable: occurrence.navigable,
    sourceId: occurrence.sourceId,
  };
  const allDay = occurrence.allDay;
  return {
    id: occurrenceEventId(occurrence),
    title: occurrence.title,
    start: allDay ? localDay(occurrence.start, occurrence.timeZone) : new Date(occurrence.start),
    end: allDay ? localDay(occurrence.end, occurrence.timeZone) : new Date(occurrence.end),
    allDay,
    backgroundColor: 'transparent',
    classNames: occurrenceClassNames(occurrence),
    extendedProps: { agenda },
  };
}

export function toEventInputs(items: readonly AgendaOccurrence[]): EventInput[] {
  return items.map(toEventInput);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

/** Identidade visual guardada em `extendedProps`, para o conteúdo próprio do chip (D2). */
export function agendaPropsOf(input: EventInput): AgendaEventProps | null {
  const extended: unknown = input.extendedProps;
  if (!isRecord(extended)) return null;
  const agenda: unknown = extended.agenda;
  if (!isRecord(agenda)) return null;
  const { kind, occurrenceAt, palette, icon, navigable, sourceId } = agenda;
  if (typeof kind !== 'string' || !KIND_SET.has(kind)) return null;
  if (typeof occurrenceAt !== 'number' || !Number.isSafeInteger(occurrenceAt)) return null;
  if (typeof palette !== 'string' || typeof icon !== 'string') return null;
  if (typeof navigable !== 'boolean') return null;
  if (sourceId !== null && typeof sourceId !== 'string') return null;
  return {
    kind: kind as AgendaKind,
    occurrenceAt,
    palette: palette as CalendarPalette,
    icon: icon as AgendaIconName,
    navigable,
    sourceId,
  };
}

/** `EventInput` (ou o evento do FullCalendar) → referência da ocorrência. */
export function fromEventInput(input: { readonly id?: string | undefined }): OccurrenceRef | null {
  return input.id === undefined ? null : parseOccurrenceEventId(input.id);
}

/** Janela visível do `datesSet`, em UTC ms, pronta para `GET /agenda/feed` (7.3). */
export interface CalendarWindow {
  readonly from: number;
  readonly to: number;
}

export function feedWindow(arg: Pick<DatesSetArg, 'start' | 'end'>): CalendarWindow {
  return { from: arg.start.getTime(), to: arg.end.getTime() };
}

/** Pedido de arrasto/redimensionamento; o adaptador não grava nada (D3 chama `move`). */
export interface OccurrenceChange {
  readonly ref: OccurrenceRef | null;
  readonly start: number;
  readonly end: number | null;
  readonly allDay: boolean;
  /** Desfaz o gesto na grade; usar quando a escrita falhar (2.8). */
  readonly revert: () => void;
}

function changeFromArg(arg: EventChangeArg): OccurrenceChange {
  const event: EventChangeArg['event'] = arg.event;
  return {
    ref: fromEventInput({ id: event.id }),
    start: event.start?.getTime() ?? 0,
    end: event.end?.getTime() ?? null,
    allDay: event.allDay,
    revert: arg.revert,
  };
}

/** Faixa selecionada na grade (clique-e-arraste ou `dateClick`). */
export interface SelectedRange {
  readonly from: number;
  readonly to: number;
  readonly allDay: boolean;
}

export interface CalendarSurfaceProps {
  readonly items: readonly AgendaOccurrence[];
  readonly view: CalendarViewId;
  /** Data de referência no formato `AAAA-MM-DD`. */
  readonly date: string;
  /** `weekStartsOn` de Configurações (3.6); domingo como padrão. */
  readonly weekStartsOn?: number;
  readonly editable?: boolean;
  readonly selectable?: boolean;
  /**
   * Nome acessível do evento (7.6), no formato de `agendaItemLabel` — "10:00–11:00, Dentista,
   * evento do calendário Pessoal". O FullCalendar não gera nome próprio (spike P1, seção 7).
   */
  readonly eventLabel?: (ref: OccurrenceRef) => string | null;
  /**
   * Nome acessível da célula do dia (7.6) — "terça, 18 de novembro, 3 itens". Vale na grade de
   * mês, que é a que tem células de dia; na grade de horários o FullCalendar não expõe uma
   * célula única por dia.
   */
  readonly dayCellLabel?: (day: string) => string | null;
  readonly onWindowChange?: (window: CalendarWindow) => void;
  readonly onEventClick?: (ref: OccurrenceRef) => void;
  readonly onEventChange?: (change: OccurrenceChange) => void;
  readonly onSelect?: (range: SelectedRange) => void;
}

/**
 * `AAAA-MM-DD` de uma data do calendário do FullCalendar. As datas de célula são meia-noite no
 * fuso do navegador; os getters locais devolvem o dia que a grade está desenhando.
 */
function dateKeyOf(date: Date): string {
  const year = String(date.getFullYear()).padStart(4, '0');
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

/**
 * Remove do CSS injetado pelo FullCalendar o `@font-face` embutido dos ícones (`fcicons`,
 * um `data:application/x-font-ttf`). A CSP do app é `font-src 'self'` e o Chrome baixa a
 * fonte declarada mesmo sem nenhum elemento `.fc-icon` na página — era o único erro de
 * console do calendário (QA-2-13). A CSP não é afrouxada por isso.
 *
 * Os ícones do tema padrão não são usados (não há barra de ferramentas do FullCalendar e a
 * opção `buttonIcons` vai desligada), então a regra pode sair. Devolve quantas regras saíram:
 * zero depois da primeira limpeza.
 */
export function stripInjectedIconFont(root: ParentNode = document): number {
  const styles = root.querySelectorAll<HTMLStyleElement>('style[data-fullcalendar]');
  let removed = 0;
  for (const style of styles) {
    const sheet = style.sheet;
    if (sheet === null) continue;
    // De trás para a frente: `deleteRule` desloca os índices seguintes.
    for (let index = sheet.cssRules.length - 1; index >= 0; index -= 1) {
      const rule = sheet.cssRules[index];
      if (rule !== undefined && rule.cssText.startsWith('@font-face')) {
        sheet.deleteRule(index);
        removed += 1;
      }
    }
  }
  return removed;
}

/** Nome acessível do evento na grade; `null` remove o atributo. */
function applyEventLabel(element: Element, label: string | null): void {
  if (label === null || label.length === 0) element.removeAttribute('aria-label');
  else element.setAttribute('aria-label', label);
}

/**
 * Superfície mínima do FullCalendar: só recebe `AgendaOccurrence` e repassa gestos.
 * Barras, chips, diálogos e a grade acessível próprios ficam nas telas (E2/D2).
 */
export function CalendarSurface({
  items,
  view,
  date,
  weekStartsOn = 0,
  editable = false,
  selectable = false,
  eventLabel,
  dayCellLabel,
  onWindowChange,
  onEventClick,
  onEventChange,
  onSelect,
}: CalendarSurfaceProps) {
  const cellElements = useRef(new Map<string, HTMLElement[]>());
  const eventElements = useRef(new Map<string, HTMLElement[]>());

  const handleDatesSet = (arg: DatesSetArg): void => {
    onWindowChange?.(feedWindow(arg));
  };

  const handleEventClick = (arg: EventClickArg): void => {
    const ref = fromEventInput({ id: arg.event.id });
    if (ref !== null) onEventClick?.(ref);
  };

  const handleChange = (arg: EventChangeArg): void => {
    onEventChange?.(changeFromArg(arg));
  };

  const handleSelect = (arg: DateSelectArg): void => {
    onSelect?.({ from: arg.start.getTime(), to: arg.end.getTime(), allDay: arg.allDay });
  };

  /*
   * Acessibilidade por cima do FullCalendar (7.6, REV-2-07). O que a biblioteca entrega, medido
   * no spike P1: eventos são `<a tabindex="0">` sem `role` e sem `aria-label`; células são
   * `role="gridcell"` sem nome; a tabela é `role="grid"` sem `aria-rowcount`/`aria-colcount`.
   * Aqui cada evento vira botão com o nome do contrato, cada célula de dia ganha o nome
   * "terça, 18 de novembro, 3 itens" e a tabela recebe as contagens. O que **não** dá para
   * fazer com a biblioteca: `tabindex` por célula e navegação por setas dentro da grade (o
   * callback de montagem da célula não permite refazer o foco) — por isso a tela oferece o
   * atalho para a visão de agenda acessível (7.6).
   */
  const handleEventMount = (arg: EventMountArg): void => {
    const ref = fromEventInput({ id: arg.event.id });
    const label = ref === null ? null : eventLabel?.(ref);
    arg.el.setAttribute('role', 'button');
    arg.el.setAttribute('tabindex', '0');
    // Texto do usuário: `dir="auto"` deixa a direção seguir o primeiro caractere forte e
    // evita que uma marca bidi no título inverta o layout do chip (SEG-2-04).
    arg.el.setAttribute('dir', 'auto');
    const elements = eventElements.current.get(arg.event.id) ?? [];
    elements.push(arg.el);
    eventElements.current.set(arg.event.id, elements);
    applyEventLabel(arg.el, label ?? null);
  };

  const handleDayCellMount = (arg: DayCellMountArg): void => {
    const day = dateKeyOf(arg.date);
    arg.el.setAttribute('role', 'gridcell');
    const elements = cellElements.current.get(day) ?? [];
    elements.push(arg.el);
    cellElements.current.set(day, elements);
    const label = dayCellLabel?.(day);
    if (label !== null && label !== undefined && label.length > 0) {
      arg.el.setAttribute('aria-label', label);
    }
  };

  const handleViewMount = (arg: ViewMountArg): void => {
    // A tabela da grade é a do scroller; a da agenda é a `fc-list-table`. As tabelas do
    // cabeçalho e do corpo ficam aninhadas dentro dela.
    const listTable = arg.el.querySelector<HTMLTableElement>('table.fc-list-table');
    const target = arg.el.querySelector<HTMLTableElement>('table.fc-scrollgrid') ?? listTable;
    if (target === null) return;
    // As colunas são as do cabeçalho: 7 no mês, 8 na semana/dia (eixo de horas + dias) e 3
    // na agenda. Contar as células da tabela inteira dava 43 no mês, porque o corpo traz
    // linhas de espaçamento com 42 células (QA-2-14).
    const headerTable = arg.el.querySelector<HTMLTableElement>('table.fc-col-header');
    const headerRow = headerTable?.rows.item(0) ?? listTable?.rows.item(0) ?? null;
    const columns = headerRow?.cells.length ?? 0;
    const bodyTable =
      arg.el.querySelector<HTMLTableElement>('.fc-timegrid-slots table') ??
      arg.el.querySelector<HTMLTableElement>('.fc-daygrid-body table');
    const rowCount = bodyTable?.rows.length ?? target.rows.length;
    if (rowCount > 0) target.setAttribute('aria-rowcount', String(rowCount));
    if (columns > 0) target.setAttribute('aria-colcount', String(columns));
  };

  // O `@font-face` dos ícones entra pelo CSSOM junto com a folha (QA-2-13); sai antes de o
  // navegador pedir a fonte. `useLayoutEffect` roda depois do `componentDidMount` do
  // FullCalendar (filho) e antes da pintura.
  useLayoutEffect(() => {
    stripInjectedIconFont();
  }, [view]);

  // Os rótulos das células não são refeitos quando o feed chega (a célula já está montada):
  // reaplica sobre os elementos guardados a cada mudança do texto (7.6).
  useEffect(() => {
    if (dayCellLabel === undefined) return;
    for (const [day, elements] of cellElements.current) {
      const label = dayCellLabel(day);
      for (const element of elements) {
        if (label === null || label.length === 0) element.removeAttribute('aria-label');
        else element.setAttribute('aria-label', label);
      }
    }
  }, [dayCellLabel]);

  // Mesma coisa para o evento: depois do arrasto o texto e a posição mudam, mas o
  // `eventDidMount` não roda de novo. Sem isto o `aria-label` ficava no horário antigo
  // (QA-2-16), e o redimensionar herdava o mesmo defeito (QA-2-17).
  useEffect(() => {
    if (eventLabel === undefined) return;
    for (const [eventId, elements] of eventElements.current) {
      const ref = parseOccurrenceEventId(eventId);
      if (ref === null) continue;
      const label = eventLabel(ref);
      for (const element of elements) {
        if (element.isConnected) applyEventLabel(element, label ?? null);
      }
    }
  }, [eventLabel]);

  const options: CalendarOptions = {
    plugins: [...CALENDAR_PLUGINS],
    locale: CALENDAR_LOCALE,
    initialView: FULLCALENDAR_VIEW[view],
    initialDate: date,
    firstDay: firstDayOf(weekStartsOn),
    headerToolbar: false,
    // Sem ícones do tema (QA-2-13): a fonte `fcicons` não é usada e o `@font-face` sai da
    // folha; nenhuma barra de ferramentas nossa depende dela.
    buttonIcons: false,
    height: CALENDAR_GRID_HEIGHT,
    // Eixo e hora em 24 h, como o resto do app (7.3).
    slotLabelFormat: CALENDAR_HOUR_FORMAT,
    eventTimeFormat: CALENDAR_HOUR_FORMAT,
    events: toEventInputs(items),
    datesSet: handleDatesSet,
    eventClick: handleEventClick,
    eventDidMount: handleEventMount,
    dayCellDidMount: handleDayCellMount,
    viewDidMount: handleViewMount,
    ...(editable ? { editable: true, eventDrop: handleChange, eventResize: handleChange } : {}),
    ...(selectable ? { selectable: true, select: handleSelect } : {}),
  };

  // Trocar de visão remonta o painel; a folha de estilo injetada é a mesma da página
  // (um `<style data-fullcalendar>` só), então a CSP não muda ao navegar entre visões.
  return <FullCalendar key={view} {...options} />;
}
