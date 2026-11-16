import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiPut,
  defaultCalendarId,
  freezeClockAt,
  isList,
  isRecord,
  patchSettings,
  signIn,
} from './helpers.ts';

/**
 * Baselines visuais da fase 2 (contrato, seções 1 e 9.6/F2): calendário nas quatro visões,
 * tarefas, rotinas e Início, nos temas claro e escuro, a 1280 px e a 360 px.
 *
 * Data e relógio fixos: `2027-03-10T13:00:00Z` é quarta-feira, 10:00 em São Paulo. O mês de
 * março de 2027 é **só desta captura** — nenhum outro teste cria item nessa data, então o que
 * aparece na grade é exatamente o conjunto semeado abaixo. Semear é idempotente: a primeira
 * captura cria o conjunto, as outras o encontram pronto.
 *
 * A captura da Início mascara o cartão de Lembretes (fase 0, já coberto pelas baselines de
 * `90-regressao-visual.spec.ts`): ele lista os lembretes pendentes que os testes anteriores
 * deixaram, e isso não é o que esta baseline mede.
 */

const FROZEN_NOW = '2027-03-10T13:00:00.000Z';
const DAY = '2027-03-10';
const TIME_ZONE = 'America/Sao_Paulo';
const MARCH_FIRST = '2027-03-12';
const ALL_DAY_START = '2027-03-20';
const ALL_DAY_END = '2027-03-22';

type Theme = 'light' | 'dark';

interface Screen {
  readonly name: string;
  readonly path: string;
  readonly fullPage: boolean;
  /** Espera o conteúdo da tela estar desenhado; a lista de 360 px não tem os mesmos papéis. */
  readonly ready: (page: Page, width: 1280 | 360) => Promise<void>;
  /**
   * Elemento fotografado em vez da página inteira. A Início é medida pelo cartão (a página
   * inteira é dominada pelo cartão de Lembretes da fase 0, que é baseline de `90`).
   */
  readonly target?: (page: Page) => Locator;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Instante UTC de um dia (`AAAA-MM-DD`) e hora (`HH:MM`) de parede em São Paulo. */
function instantOf(day: string, time: string): number {
  const dayParts = day.split('-');
  const timeParts = time.split(':');
  const wallClock = Date.UTC(
    Number(dayParts[0] ?? '0'),
    Number(dayParts[1] ?? '1') - 1,
    Number(dayParts[2] ?? '1'),
    Number(timeParts[0] ?? '0'),
    Number(timeParts[1] ?? '0'),
  );
  // Março de 2027 no Brasil não tem horário de verão: o deslocamento é fixo em −03:00.
  return wallClock + 3 * 60 * 60_000;
}

/** Nomes dos calendários que já existem no cofre. */
async function calendarNames(page: Page): Promise<string[]> {
  const response = await page.request.get('/api/v1/calendars');
  expect(response.ok(), 'GET /calendars falhou').toBe(true);
  const body: unknown = await response.json();
  if (!isRecord(body)) return [];
  const items = body['items'];
  if (!isList(items)) return [];
  const names: string[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const name = item['name'];
    if (typeof name === 'string') names.push(name);
  }
  return names;
}

/**
 * Conjunto fixo da captura: dois calendários, uma série semanal, um evento com hora, um de dia
 * inteiro, três tarefas, uma rotina com três passos e um lembrete avulso.
 */
async function seedVisualData(page: Page): Promise<void> {
  const names = await calendarNames(page);
  if (names.includes('Trabalho')) return;

  await apiCreate(page, '/api/v1/calendars', { name: 'Trabalho', palette: 'amber' });
  const personal = await defaultCalendarId(page);

  await apiCreate(page, '/api/v1/events', {
    calendarId: personal,
    title: 'Reunião de equipe',
    startAt: instantOf(DAY, '09:00'),
    endAt: instantOf(DAY, '10:00'),
    timeZone: TIME_ZONE,
    location: 'Sala 2',
    rrule: 'FREQ=WEEKLY;BYDAY=WE;COUNT=8',
    reminderMinutes: [10],
  });
  await apiCreate(page, '/api/v1/events', {
    calendarId: personal,
    title: 'Dentista',
    startAt: instantOf(DAY, '14:00'),
    endAt: instantOf(DAY, '15:00'),
    timeZone: TIME_ZONE,
    location: 'Clínica do Centro',
    travelMinutes: 30,
  });
  await apiCreate(page, '/api/v1/events', {
    calendarId: personal,
    title: 'Viagem a Ouro Preto',
    allDay: true,
    startDate: ALL_DAY_START,
    endDate: ALL_DAY_END,
    timeZone: TIME_ZONE,
  });

  await apiCreate(page, '/api/v1/tasks', {
    title: 'Revisar o orçamento',
    dueDate: DAY,
    priority: 'high',
    estimateMinutes: 45,
  });
  await apiCreate(page, '/api/v1/tasks', {
    title: 'Comprar presente',
    dueDate: MARCH_FIRST,
    priority: 'medium',
  });
  await apiCreate(page, '/api/v1/tasks', { title: 'Ler o livro da estante' });

  const routine = await apiCreate(page, '/api/v1/routines', {
    title: 'Rotina da manhã',
    startTime: '07:00',
    durationMinutes: 45,
    // Todos os dias: a tela de Rotinas consulta o dia no servidor (sem `date`), então a
    // rotina precisa existir em qualquer dia da semana para a captura não depender da data
    // em que a suíte roda.
    daysOfWeek: [0, 1, 2, 3, 4, 5, 6],
    reminderOffsetMinutes: 10,
  });
  const routineId = routine['id'];
  expect(typeof routineId).toBe('string');
  await apiPut(page, `/api/v1/routines/${String(routineId)}/steps`, {
    baseRevision: 1,
    steps: [{ title: 'Alongar' }, { title: 'Beber água' }, { title: 'Journaling' }],
  });

  await apiCreate(page, '/api/v1/reminders', {
    title: 'Pagar a conta de luz',
    dueAt: instantOf(DAY, '16:00'),
  });
}

/** A fonte precisa ter carregado antes da foto, senão o texto muda de largura. */
async function settle(page: Page): Promise<void> {
  await page.evaluate(() => document.fonts.ready);
  await page.mouse.move(2, 2);
}

const screens: readonly Screen[] = [
  {
    name: 'calendario-mes',
    path: `/calendario?view=month&data=${DAY}`,
    fullPage: true,
    ready: async (page, width) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      if (width === 1280) {
        await expect(page.getByRole('button', { name: /Reunião de equipe/ }).first()).toBeVisible();
      } else {
        // Em 360 px o mês é uma lista de dias com pontos de cor (7.7): o nome do dia traz o
        // resumo do que há nele.
        await expect(page.getByRole('button', { name: /10 de março.*evento/ })).toBeVisible();
      }
    },
  },
  {
    name: 'calendario-semana',
    path: `/calendario?view=week&data=${DAY}`,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Semana' })).toBeVisible();
      await expect(
        page.getByRole('button', { name: new RegExp(escapeRegExp('Dentista')) }).first(),
      ).toBeVisible();
    },
  },
  {
    name: 'calendario-dia',
    path: `/calendario?view=day&data=${DAY}`,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Dia', exact: true })).toBeVisible();
      await expect(
        page.getByRole('button', { name: new RegExp(escapeRegExp('Rotina da manhã')) }).first(),
      ).toBeVisible();
    },
  },
  {
    name: 'calendario-agenda',
    path: `/calendario?view=agenda&data=${DAY}`,
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('region', { name: 'Agenda por dia' })).toBeVisible();
      await expect(
        page
          .getByRole('button', { name: new RegExp(escapeRegExp('Pagar a conta de luz')) })
          .first(),
      ).toBeVisible();
    },
  },
  {
    name: 'tarefas',
    path: '/calendario/tarefas',
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
      await expect(
        page.getByRole('region', { name: 'Hoje' }).getByText('Revisar o orçamento'),
      ).toBeVisible();
    },
  },
  {
    name: 'rotinas',
    path: '/calendario/rotinas',
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Rotinas' })).toBeVisible();
      // O cartão leva o emoji do ícone junto do nome no cabeçalho.
      await expect(page.getByRole('region', { name: /Rotina da manhã/ })).toBeVisible();
    },
  },
  {
    name: 'inicio-agenda',
    path: '/',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Agenda de hoje' }),
    ready: async (page) => {
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      await expect(
        page.getByRole('region', { name: 'Agenda de hoje' }).getByText('Reunião de equipe'),
      ).toBeVisible();
    },
  },
  {
    name: 'inicio-tarefas',
    path: '/',
    fullPage: false,
    target: (page) => page.getByRole('region', { name: 'Tarefas e rotinas do dia' }),
    ready: async (page) => {
      await expect(
        page
          .getByRole('region', { name: 'Tarefas e rotinas do dia' })
          .getByText('Revisar o orçamento'),
      ).toBeVisible();
    },
  },
];

function defineShots(width: 1280 | 360): void {
  for (const theme of ['light', 'dark'] as const satisfies readonly Theme[]) {
    for (const screen of screens) {
      test(`${screen.name} no tema ${theme}`, async ({ page }) => {
        await freezeClockAt(page, FROZEN_NOW);
        await signIn(page);
        await patchSettings(page, { theme, density: 'comfortable' });
        await seedVisualData(page);

        await page.goto(screen.path);
        await screen.ready(page, width);
        await settle(page);

        const mask = [page.locator('time')];
        const name = `${screen.name}-${width}-${theme}.png`;
        if (screen.target !== undefined) {
          await expect(screen.target(page)).toHaveScreenshot(name, { mask });
        } else {
          await expect(page).toHaveScreenshot(name, { fullPage: screen.fullPage, mask });
        }
      });
    }
  }
}

function defineCaptures(width: 1280 | 360): void {
  test.beforeEach(({}, testInfo) => {
    test.skip(
      testInfo.project.name !== 'desktop',
      'as duas larguras são capturadas no projeto de computador, com `test.use` próprio.',
    );
  });
  defineShots(width);
}

// As duas larguras rodam no projeto `desktop`, antes dos fluxos de `calendario.spec.ts` e
// `integracao-fase-2.spec.ts` (que só rodam no projeto `mobile`): o cofre das capturas tem
// apenas o que os testes de telas da fase 0/1 deixaram — nada de evento, tarefa ou rotina.
test.describe('baselines do calendário em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines do calendário em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
