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
  readonly ready: (page: Page, width: 1280 | 360) => Promise<void>;
  readonly target?: (page: Page) => Locator;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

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
  return wallClock + 3 * 60 * 60_000;
}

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
        page.getByRole('region', { name: 'Tarefas por projeto' }).getByText('Revisar o orçamento'),
      ).toBeVisible();
    },
  },
  {
    name: 'rotinas',
    path: '/calendario/rotinas',
    fullPage: true,
    ready: async (page) => {
      await expect(page.getByRole('heading', { level: 1, name: 'Rotinas' })).toBeVisible();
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

test.describe('baselines do calendário em 1280 px', () => {
  test.use({ viewport: { width: 1280, height: 800 } });
  defineCaptures(1280);
});

test.describe('baselines do calendário em 360 px', () => {
  test.use({ viewport: { width: 360, height: 800 }, isMobile: true, hasTouch: true });
  defineCaptures(360);
});
