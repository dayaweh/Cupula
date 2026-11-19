import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { AgendaOccurrence } from '@cupula/contracts';
import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  agendaPropsOf,
  CALENDAR_GRID_HEIGHT,
  CALENDAR_HOUR_FORMAT,
  CALENDAR_LOCALE,
  CalendarSurface,
  externalDropOf,
  feedWindow,
  firstDayOf,
  fromEventInput,
  isIconFontRule,
  localDay,
  occurrenceEventId,
  parseOccurrenceEventId,
  stripInjectedIconFont,
  toEventInput,
  toEventInputs,
} from './fullcalendar-adapter.tsx';

/*
 * Spike P1 do contrato da fase 2 (6.5, 7.3, 7.4 e 7.6).
 *
 * O jsdom é aceito como prova de estabilidade do CSS injetado (foi assim que o spike foi
 * medido, e o relatório diz isso). O Chrome real foi usado à parte, com a CSP de verdade,
 * e os números dos dois bateram: um `<style data-fullcalendar>` **vazio** e as regras
 * entrando por `sheet.insertRule`.
 */

const HOUR = 60 * 60 * 1_000;
const EVENT_ID = '0199c0de-0000-7000-8000-000000000001';
const TASK_ID = '0199c0de-0000-7000-8000-000000000002';
const CALENDAR_ID = '0199c0de-0000-7000-8000-0000000000aa';
/** Fuso do usuário nos testes; o mesmo dos fixtures, e explícito porque o adaptador exige. */
const TZ = 'America/Sao_Paulo';

const timed: AgendaOccurrence = {
  kind: 'event',
  id: EVENT_ID,
  occurrenceAt: Date.UTC(2026, 10, 15, 12, 0),
  title: 'Dentista',
  start: Date.UTC(2026, 10, 15, 12, 0),
  end: Date.UTC(2026, 10, 15, 13, 0),
  allDay: false,
  timeZone: 'America/Sao_Paulo',
  palette: 'blue',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: { calendarId: CALENDAR_ID },
};

// 17/11 00:00 em São Paulo (UTC−3); o fim é o dia seguinte ao último dia (exclusivo).
const allDay: AgendaOccurrence = {
  kind: 'event',
  id: '0199c0de-0000-7000-8000-000000000003',
  occurrenceAt: Date.UTC(2026, 10, 17, 3, 0),
  title: 'Viagem',
  start: Date.UTC(2026, 10, 17, 3, 0),
  end: Date.UTC(2026, 10, 19, 3, 0),
  allDay: true,
  timeZone: 'America/Sao_Paulo',
  palette: 'amber',
  icon: 'calendar-days',
  sourceId: CALENDAR_ID,
  navigable: true,
  meta: {},
};

const task: AgendaOccurrence = {
  kind: 'task',
  id: TASK_ID,
  occurrenceAt: Date.UTC(2026, 10, 17, 3, 0),
  title: 'Pagar conta',
  start: Date.UTC(2026, 10, 17, 3, 0),
  end: Date.UTC(2026, 10, 17, 3, 30),
  allDay: false,
  timeZone: 'America/Sao_Paulo',
  palette: 'green',
  icon: 'square-check',
  sourceId: null,
  navigable: true,
  meta: { status: 'open' },
};

const items: readonly AgendaOccurrence[] = [timed, allDay, task];

/** Mesmo evento, agora importado do Google (`meta.origin`, 5.2 da fase 3). */
const googleEvent: AgendaOccurrence = {
  ...timed,
  id: '0199c0de-0000-7000-8000-000000000004',
  title: 'Consulta',
  meta: { calendarId: CALENDAR_ID, origin: 'google' },
};

function styleElement(): HTMLStyleElement | null {
  return document.querySelector<HTMLStyleElement>('style[data-fullcalendar]');
}

function rules(): string[] {
  const sheet = styleElement()?.sheet;
  if (sheet === null || sheet === undefined) return [];
  return [...sheet.cssRules].map((rule) => rule.cssText);
}

/** A CSP publicada pelo servidor; o teste do front confere o hash contra ela. */
function securitySource(): string {
  return readFileSync(
    path.resolve(import.meta.dirname, '../../../../..', 'apps/server/src/security.ts'),
    'utf8',
  );
}

/**
 * QA-4-03: o `@font-face` não pode nem existir na folha **no import**. O FullCalendar injeta o
 * CSS na avaliação dos próprios módulos, antes de qualquer componente montar; por isso o
 * filtro mora num módulo importado antes dele (`fullcalendar-font-guard.tsx`). Este teste roda
 * antes de qualquer `render` e falha se a regra tiver entrado — o que era o defeito de origem
 * do erro de CSP (o `useLayoutEffect` removia depois, e o Chrome já tinha pedido a fonte).
 */
describe('QA-4-03: a folha já nasce sem o @font-face', () => {
  it('no import do adaptador, nenhuma regra de fonte existe e as demais estão lá', () => {
    expect(rules()).toHaveLength(248);
    expect(rules().filter((rule) => rule.startsWith('@font-face'))).toEqual([]);
  });
});

describe('adaptador AgendaOccurrence ⇄ EventInput (7.3)', () => {
  it('eixo, nomes e semana seguem o português e as preferências (7.3)', () => {
    // O locale é o do pacote MIT, não uma tradução nossa.
    expect(CALENDAR_LOCALE.code).toBe('pt-br');
    // 24 h: nada de AM/PM no eixo nem na hora do evento.
    expect(CALENDAR_HOUR_FORMAT).toMatchObject({
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    expect(firstDayOf(0)).toBe(0);
    expect(firstDayOf(1)).toBe(1);
    expect(firstDayOf(6)).toBe(6);
    // Valor inválido não derruba a grade: volta ao domingo.
    expect(firstDayOf(-1)).toBe(0);
    expect(firstDayOf(7)).toBe(0);
    expect(firstDayOf(1.5)).toBe(0);

    const week = render(
      <CalendarSurface
        items={items}
        timeZone={TZ}
        view="week"
        date="2026-11-15"
        weekStartsOn={0}
      />,
    );
    const headers = [...week.container.querySelectorAll('.fc-col-header-cell')].map(
      (cell) => cell.textContent,
    );
    expect(headers).toHaveLength(7);
    // Domingo, 15/11/2026, no português do Brasil.
    expect(headers.at(0) ?? '').toContain('dom');
    expect(headers.at(0) ?? '').toContain('15');
    expect(headers.at(6) ?? '').toContain('sáb');
    // O eixo de horas é 24 h (07:00, não 7 AM).
    const slots = [...week.container.querySelectorAll('.fc-timegrid-slot-label')].map(
      (slot) => slot.textContent,
    );
    expect(slots).toContain('07:00');
    expect(slots.join(' ')).not.toMatch(/AM|PM/i);
    week.unmount();

    // `weekStartsOn = 1`: a mesma semana começa na segunda (9/11), não no domingo.
    const mondayFirst = render(
      <CalendarSurface
        items={items}
        timeZone={TZ}
        view="week"
        date="2026-11-15"
        weekStartsOn={1}
      />,
    );
    const firstHeader = mondayFirst.container.querySelector('.fc-col-header-cell')?.textContent;
    expect(firstHeader).toContain('seg');
    expect(firstHeader).toContain('9');
    mondayFirst.unmount();
  });

  it('a grade mede o conteúdo, não uma altura fixa: o contêiner não tem altura (QA-2-02)', () => {
    // Com `height: '100%'` o FullCalendar media o pai (sem altura) e desenhava `.fc` com 0 px.
    expect(CALENDAR_GRID_HEIGHT).toBe('auto');

    const view = render(
      <CalendarSurface items={items} timeZone={TZ} view="month" date="2026-11-15" />,
    );
    const grid = view.container.querySelector<HTMLElement>('.fc');
    expect(grid).not.toBeNull();
    // A grade não pede 100% de um pai que não define altura.
    expect(grid?.getAttribute('style') ?? '').not.toContain('height: 100%');
    expect(view.container.querySelector('.fc-event')).not.toBeNull();
  });

  it('traduz ocorrência com horário para EventInput, com id estável por ocorrência', () => {
    const input = toEventInput(timed);
    expect(input.id).toBe(`event:${EVENT_ID}:${timed.occurrenceAt}`);
    expect(occurrenceEventId(timed)).toBe(input.id);
    expect(input.title).toBe('Dentista');
    expect(input.allDay).toBe(false);
    expect(input.start).toBeInstanceOf(Date);
    expect((input.start as Date).getTime()).toBe(timed.start);
    expect((input.end as Date).getTime()).toBe(timed.end);
    expect(input.backgroundColor).toBe('transparent');
    expect(input.classNames).toEqual([
      'fc-agenda-item',
      'fc-agenda-event',
      'fc-agenda-palette-blue',
      '[unicode-bidi:isolate]',
    ]);
  });

  it('dia inteiro vira data local no fuso do evento, com fim exclusivo', () => {
    const input = toEventInput(allDay);
    expect(input.allDay).toBe(true);
    // O instante é 00:00 em São Paulo: mandar o instante cru faria o evento andar um dia.
    expect(input.start).toBe('2026-11-17');
    expect(input.end).toBe('2026-11-19');
  });

  it('localDay respeita o fuso, o DST e cai para UTC num fuso inválido', () => {
    expect(localDay(Date.UTC(2026, 10, 17, 2, 59), 'America/Sao_Paulo')).toBe('2026-11-16');
    expect(localDay(Date.UTC(2026, 10, 17, 3, 0), 'America/Sao_Paulo')).toBe('2026-11-17');
    expect(localDay(Date.UTC(2026, 10, 17, 23, 30), 'UTC')).toBe('2026-11-17');
    // 00:30 em Lisboa no dia em que o horário de verão começa continua sendo o dia 29.
    expect(localDay(Date.UTC(2026, 2, 29, 0, 30), 'Europe/Lisbon')).toBe('2026-03-29');
    expect(localDay(Date.UTC(2026, 10, 17, 23, 30), 'Fuso/Que/Nao/Existe')).toBe('2026-11-17');
  });

  it('o id volta para a ocorrência; id estranho devolve null em vez de lançar', () => {
    const input = toEventInput(timed);
    expect(fromEventInput(input)).toEqual({
      kind: 'event',
      id: EVENT_ID,
      occurrenceAt: timed.occurrenceAt,
    });
    for (const id of [
      '',
      'event',
      'event:',
      ':x:1',
      'event:x:abc',
      'desconhecido:x:1',
      'event:x:1:2:3',
    ]) {
      expect(parseOccurrenceEventId(id), id).toBeNull();
    }
    expect(fromEventInput({})).toBeNull();
    // A ocorrência é a chave: duas datas da mesma série não colidem.
    const other = parseOccurrenceEventId(
      occurrenceEventId({ ...timed, occurrenceAt: timed.occurrenceAt + 7 * 24 * HOUR }),
    );
    expect(other?.occurrenceAt).toBe(timed.occurrenceAt + 7 * 24 * HOUR);
    expect(other?.id).toBe(EVENT_ID);
  });

  it('guarda paleta, ícone e fonte para o chip ler sem cor fixa (7.4)', () => {
    const props = agendaPropsOf(toEventInput(task));
    expect(props).toEqual({
      kind: 'task',
      occurrenceAt: task.occurrenceAt,
      palette: 'green',
      icon: 'square-check',
      navigable: true,
      sourceId: null,
      origin: 'local',
      taskBlock: false,
      done: false,
    });
    // A origem do feed chega ao chip (fase 3, 7.4): só `google` ganha a nuvem.
    expect(agendaPropsOf(toEventInput(googleEvent))?.origin).toBe('google');
    expect(agendaPropsOf({ id: 'x', extendedProps: {} })).toBeNull();
    expect(agendaPropsOf({ id: 'x', extendedProps: { agenda: { kind: 'evento' } } })).toBeNull();
    expect(
      agendaPropsOf({
        id: 'x',
        extendedProps: {
          agenda: {
            kind: 'task',
            occurrenceAt: 0,
            palette: 'green',
            icon: 'square-check',
            navigable: true,
            sourceId: null,
            origin: 'outra',
          },
        },
      }),
    ).toBeNull();
  });

  it('a janela do datesSet vira from/to em UTC ms para o feed', () => {
    const window = feedWindow({ start: new Date(1_000), end: new Date(62 * 24 * HOUR) });
    expect(window).toEqual({ from: 1_000, to: 62 * 24 * HOUR });
  });

  it('monta a grade a partir do feed sem chamar a API', () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal('fetch', fetchSpy);

    const view = render(
      <CalendarSurface
        items={items}
        timeZone={TZ}
        view="month"
        date="2026-11-15"
        onEventClick={() => {}}
      />,
    );
    expect(view.container.querySelectorAll('.fc-event').length).toBeGreaterThanOrEqual(3);
    expect(toEventInputs(items)).toHaveLength(3);
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});

describe('spike P1: o <style> que o FullCalendar injeta', () => {
  it('é um único elemento, vazio: o CSS entra por CSSOM, não por texto', () => {
    render(<CalendarSurface items={items} timeZone={TZ} view="month" date="2026-11-15" />);
    const styles = document.querySelectorAll('style[data-fullcalendar]');
    expect(styles).toHaveLength(1);
    const element = styles[0] as HTMLStyleElement;
    // É este vazio que explica o hash da CSP ser o da string vazia.
    expect(element.textContent).toBe('');
    expect(element.attributes).toHaveLength(1);
    expect(element.getAttribute('data-fullcalendar')).toBe('');
    // 248 regras é o total dos cinco pacotes em 6.1.22 menos o `@font-face` dos ícones, que
    // o adaptador remove (QA-2-13); se a versão subir, este número muda e o hash precisa
    // ser conferido de novo (scripts/calendar-csp-hashes.mjs).
    expect(rules()).toHaveLength(248);
  });

  it('nenhum elemento usa a fonte de ícones e o @font-face sai da folha (QA-2-13)', () => {
    for (const view of ['month', 'week', 'day', 'agenda'] as const) {
      const rendered = render(
        <CalendarSurface items={items} timeZone={TZ} view={view} date="2026-11-15" />,
      );
      // A CSP do app é `font-src 'self'`: o `@font-face` com `data:` não pode existir, que
      // é o que fazia o Chrome pedir a fonte e acusar violação no console.
      expect(rules().filter((rule) => rule.startsWith('@font-face'))).toEqual([]);
      expect(rendered.container.querySelectorAll('.fc-icon')).toHaveLength(0);
      expect(rendered.container.innerHTML).not.toContain('fc-icon');
      rendered.unmount();
    }
    // Nada mais a remover: a limpeza é idempotente.
    expect(stripInjectedIconFont()).toBe(0);
  });

  it('o hash do texto do elemento é o que a CSP publica (S14)', () => {
    render(<CalendarSurface items={items} timeZone={TZ} view="month" date="2026-11-15" />);
    const text = styleElement()?.textContent ?? '';
    const hash = `sha256-${createHash('sha256').update(text, 'utf8').digest('base64')}`;
    expect(hash).toBe('sha256-47DEQpj8HBSa+/TImW+5JCeuQeRkm5NMpJWZG3hSuFU=');
    expect(securitySource()).toContain(`CALENDAR_STYLE_HASH = '${hash}'`);
    // O hash do texto das regras NÃO autoriza o elemento (conferido no Chrome).
    const rulesHash = createHash('sha256').update(rules().join('\n'), 'utf8').digest('base64');
    expect(rulesHash).not.toBe(hash.slice('sha256-'.length));
  });

  it('o texto das regras é o mesmo entre montagens, visões e builds', () => {
    const view = render(
      <CalendarSurface items={items} timeZone={TZ} view="month" date="2026-11-15" />,
    );
    const first = rules();
    view.rerender(<CalendarSurface items={items} timeZone={TZ} view="week" date="2026-11-15" />);
    expect(rules()).toEqual(first);
    view.rerender(<CalendarSurface items={items} timeZone={TZ} view="day" date="2026-11-15" />);
    expect(rules()).toEqual(first);
    view.unmount();

    render(<CalendarSurface items={items} timeZone={TZ} view="agenda" date="2026-11-15" />);
    // Sem duplicar regra na remontagem: o elemento é reaproveitado, não recriado.
    expect(document.querySelectorAll('style[data-fullcalendar]')).toHaveLength(1);
    expect(rules()).toEqual(first);
  });

  it('as cores vêm por variável CSS; o style="" só carrega geometria', () => {
    render(<CalendarSurface items={items} timeZone={TZ} view="month" date="2026-11-15" />);
    const all = rules();
    // A paleta do design system sobrescreve --fc-* (D2); aqui o dado é a variável.
    expect(all.filter((rule) => rule.includes('var(--fc-'))).toHaveLength(50);
    const literal = all.filter((rule) => /#[0-9a-f]{3,8}\b/i.test(rule));
    expect(literal).toHaveLength(2);
    for (const rule of literal) expect(rule.startsWith(':root')).toBe(true);

    for (const element of document.querySelectorAll<HTMLElement>('.fc-event')) {
      const inline = element.getAttribute('style') ?? '';
      expect(inline).not.toMatch(/#[0-9a-f]{3,8}\b/i);
      expect(inline).not.toMatch(/rgba?\(|hsla?\(/i);
    }
  });

  it('o teclado alcança os eventos e a grade publica nomes e contagens (7.6, REV-2-07)', () => {
    const label = '09:00–10:00, Dentista, evento do calendário Pessoal';
    const cellLabel = 'terça, 17 de novembro, 2 itens';
    render(
      <CalendarSurface
        items={items}
        timeZone={TZ}
        view="month"
        date="2026-11-15"
        editable
        selectable
        eventLabel={() => label}
        dayCellLabel={() => cellLabel}
        onEventClick={() => {}}
      />,
    );
    const events = [...document.querySelectorAll('.fc-event')];
    expect(events.length).toBeGreaterThanOrEqual(3);
    for (const element of events) {
      expect(element.getAttribute('tabindex')).toBe('0');
      // O FullCalendar entrega `<a>` sem role nem nome; o adaptador põe os dois (7.6).
      expect(element.getAttribute('role')).toBe('button');
      expect(element.getAttribute('aria-label')).toBe(label);
      // Texto do usuário: direção automática e isolação bidi (SEG-2-04).
      expect(element.getAttribute('dir')).toBe('auto');
      expect(element.className).toContain('[unicode-bidi:isolate]');
    }

    // A tabela já é `role="grid"`; as contagens que o contrato pede são nossas.
    const table = document.querySelector('table.fc-scrollgrid');
    expect(table?.getAttribute('role')).toBe('grid');
    expect(Number(table?.getAttribute('aria-rowcount'))).toBeGreaterThan(0);
    expect(Number(table?.getAttribute('aria-colcount'))).toBeGreaterThanOrEqual(7);

    const cells = [...document.querySelectorAll('td[role="gridcell"]')];
    expect(cells.length).toBeGreaterThanOrEqual(35);
    expect(cells.every((cell) => cell.getAttribute('aria-label') === cellLabel)).toBe(true);
    // O limite que fica: as células continuam sem `tabindex`, então não há setas dentro da
    // grade. A tela declara o atalho para a visão de agenda acessível (REV-2-07).
    expect(cells.filter((cell) => cell.hasAttribute('tabindex'))).toHaveLength(0);
    // O adaptador não inventa anúncio: o `aria-live` do período é de cada visão (7.6).
    expect(document.querySelectorAll('[aria-live]')).toHaveLength(0);
  });

  it('as contagens da grade são as colunas e linhas de verdade (QA-2-14)', () => {
    const counts = (view: 'month' | 'week' | 'day') => {
      const rendered = render(
        <CalendarSurface items={items} timeZone={TZ} view={view} date="2026-11-15" />,
      );
      const table = rendered.container.querySelector('table.fc-scrollgrid');
      const result = {
        columns: Number(table?.getAttribute('aria-colcount')),
        rows: Number(table?.getAttribute('aria-rowcount')),
      };
      rendered.unmount();
      return result;
    };

    // Mês: sete colunas de dia e as seis semanas da grade (nunca 43).
    expect(counts('month').columns).toBe(7);
    expect(counts('month').rows).toBe(6);
    // Semana: sete dias mais o eixo de horas; as horas viram as linhas.
    expect(counts('week').columns).toBe(8);
    expect(counts('week').rows).toBeGreaterThan(24);
    // Dia: um dia mais o eixo de horas.
    expect(counts('day').columns).toBe(2);
    expect(counts('day').rows).toBeGreaterThan(24);
  });

  it('o nome do evento é reescrito quando o feed muda (QA-2-16)', () => {
    const label = (when: string) => `${when}, Dentista, evento do calendário Pessoal`;
    const rendered = render(
      <CalendarSurface
        items={items}
        timeZone={TZ}
        view="week"
        date="2026-11-15"
        eventLabel={() => label('10:00–11:00')}
      />,
    );
    const event = rendered.container.querySelector('.fc-event');
    expect(event?.getAttribute('aria-label')).toBe(label('10:00–11:00'));

    // O arrasto troca o horário: o feed chega de novo com o rótulo novo, e o `eventDidMount`
    // não roda outra vez. Sem o efeito, o nome ficava no horário antigo.
    const moved = items.map((item) => ({
      ...item,
      start: item.start + HOUR,
      end: item.end + HOUR,
    }));
    rendered.rerender(
      <CalendarSurface
        items={moved}
        timeZone={TZ}
        view="week"
        date="2026-11-15"
        eventLabel={() => label('11:00–12:00')}
      />,
    );
    const after = rendered.container.querySelector('.fc-event');
    expect(after?.getAttribute('aria-label')).toBe(label('11:00–12:00'));
  });
});

/**
 * QA-3-02: o `@font-face` dos ícones não pode existir na folha em momento nenhum. A correção
 * antiga (QA-2-13) removia depois de inserir, e o Chrome já tinha pedido a fonte `data:` — o
 * console acusava `font-src 'self'` em toda abertura do calendário. Agora ele é descartado na
 * inserção.
 */
describe('QA-3-02: o @font-face dos ícones é descartado na inserção', () => {
  it('insertRule de fonte não cria regra e não deixa o índice do lote inválido', () => {
    const style = document.createElement('style');
    document.head.append(style);
    const sheet = style.sheet;
    if (sheet === null) throw new Error('O jsdom não criou a folha de estilo.');

    const font =
      '@font-face { font-family: "fcicons"; src: url("data:application/x-font-ttf;base64,AAE=") format("truetype"); }';
    expect(isIconFontRule(font)).toBe(true);
    expect(sheet.insertRule(font, 0)).toBe(-1);
    expect(sheet.cssRules).toHaveLength(0);

    // O FullCalendar conta as posições antes do lote; com uma regra a menos, o índice seguinte
    // passa do fim. O filtro limita ao tamanho atual em vez de lançar `IndexSizeError`.
    expect(sheet.insertRule('.fc-x { margin: 0; }', 4)).toBe(0);
    expect(sheet.cssRules).toHaveLength(1);
    expect([...sheet.cssRules].some((rule) => rule.cssText.startsWith('@font-face'))).toBe(false);
    style.remove();
  });
});

/**
 * QA-3-04: a marca de espelhado da 7.4 precisa aparecer no chip da grade (mês, semana e dia),
 * não só na agenda e no Início. O nome acessível do evento (7.6) continua trazendo o texto.
 */
describe('QA-3-04: marca de espelhado no chip da grade', () => {
  it.each(['month', 'week', 'day'] as const)(
    'visão %s: só o evento do Google ganha a nuvem',
    (view) => {
      const rendered = render(
        <CalendarSurface
          items={[timed, googleEvent]}
          timeZone={TZ}
          view={view}
          date="2026-11-15"
        />,
      );
      const marks = rendered.container.querySelectorAll('.fc-event [data-google-mark]');
      expect(marks).toHaveLength(1);
      const mark = marks[0];
      expect(mark).toHaveAttribute('aria-label', 'do Google');
      expect(mark?.querySelector('svg')).not.toBeNull();
      expect(rendered.container.textContent).toContain('Consulta');
      rendered.unmount();
    },
  );

  it('evento local não ganha a marca no chip', () => {
    const rendered = render(
      <CalendarSurface items={[timed]} timeZone={TZ} view="month" date="2026-11-15" />,
    );
    expect(rendered.container.querySelectorAll('[data-google-mark]')).toHaveLength(0);
  });
});

/**
 * Fase 6, 2.7: a tarefa com projeto veste a paleta e mostra o nome do projeto em texto no chip;
 * o bloco de tarefa concluída continua na grade, marcado com check e texto, nunca só com cor.
 */
describe('chips de projeto e bloco de tarefa (fase 6, 2.7)', () => {
  const projectTask: AgendaOccurrence = {
    ...task,
    palette: 'violet',
    meta: {
      status: 'open',
      taskId: TASK_ID,
      projectId: '0199c0de-0000-7000-8000-000000000099',
      projectName: 'Reforma da cozinha',
      projectPalette: 'violet',
    },
  };

  const doneBlock: AgendaOccurrence = {
    kind: 'event',
    id: '0199c0de-0000-7000-8000-0000000000b1',
    occurrenceAt: Date.UTC(2026, 10, 17, 12, 0),
    title: 'Pintar a parede',
    start: Date.UTC(2026, 10, 17, 12, 0),
    end: Date.UTC(2026, 10, 17, 13, 0),
    allDay: false,
    timeZone: TZ,
    palette: 'violet',
    icon: 'calendar-days',
    sourceId: CALENDAR_ID,
    navigable: true,
    meta: {
      eventId: '0199c0de-0000-7000-8000-0000000000b1',
      calendarId: CALENDAR_ID,
      taskId: '0199c0de-0000-7000-8000-0000000000b2',
      status: 'done',
    },
  };

  it('a tarefa de projeto leva o nome do projeto em texto no chip', () => {
    const rendered = render(
      <CalendarSurface items={[projectTask]} timeZone={TZ} view="month" date="2026-11-17" />,
    );
    const name = rendered.container.querySelector('[data-project-name]');
    expect(name?.textContent).toContain('Reforma da cozinha');
    expect(rendered.container.textContent).toContain('Pagar conta');
    rendered.unmount();
  });

  it('o bloco de tarefa concluída é marcado por texto e ícone, não só por cor', () => {
    const rendered = render(
      <CalendarSurface items={[doneBlock]} timeZone={TZ} view="week" date="2026-11-17" />,
    );
    const chip = rendered.container.querySelector('.fc-agenda-task-block');
    expect(chip).not.toBeNull();
    expect(chip?.classList.contains('fc-agenda-done')).toBe(true);
    const mark = rendered.container.querySelector('[data-done-mark]');
    expect(mark).toHaveAttribute('aria-label', 'concluída');
    expect(mark?.querySelector('svg')).not.toBeNull();
    rendered.unmount();
  });

  it('o bloco de tarefa aberta não é marcado como concluído', () => {
    const rendered = render(
      <CalendarSurface
        items={[{ ...doneBlock, meta: { ...doneBlock.meta, status: 'open' } }]}
        timeZone={TZ}
        view="week"
        date="2026-11-17"
      />,
    );
    const chip = rendered.container.querySelector('.fc-agenda-task-block');
    expect(chip?.classList.contains('fc-agenda-done')).toBe(false);
    expect(rendered.container.querySelector('[data-done-mark]')).toBeNull();
    rendered.unmount();
  });

  it('o gesto solto entrega o id da tarefa, o instante e o dia inteiro para a casca', () => {
    const element = document.createElement('li');
    element.dataset.taskDrag = TASK_ID;
    const date = new Date(Date.UTC(2026, 10, 17, 14, 0));

    expect(externalDropOf({ draggedEl: element, date, allDay: false })).toEqual({
      taskId: TASK_ID,
      date: date.getTime(),
      allDay: false,
    });

    const foreign = document.createElement('li');
    expect(externalDropOf({ draggedEl: foreign, date, allDay: true })).toEqual({
      taskId: null,
      date: date.getTime(),
      allDay: true,
    });
  });
});
