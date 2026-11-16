import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiPut,
  defaultCalendarId,
  idFrom,
  isList,
  isRecord,
  localDateTimeInput,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

/**
 * Integrações entre áreas da fase 2 (contrato, seção 2.16, achado REV-2-08): I1, I2, I6, I7,
 * I8 e I10 no navegador de verdade.
 *
 * Cada teste prepara o mínimo pela API (uma nota com checklist, uma série, uma rotina) e faz na
 * tela o que o contrato manda provar — "virar tarefa" no painel da nota, captura rápida da
 * Início, paleta de comandos, clique no item do calendário. As leituras de conferência usam a
 * API porque a afirmação é sobre o vínculo (`page_id`, link do bloco), não sobre pixels.
 *
 * Os dois tamanhos de tela rodam no projeto `mobile`, como em `calendario.spec.ts`: os fluxos
 * criam dados no dia de hoje e não podem contaminar as capturas visuais de `90`/`92`.
 */

type Viewport = 'desktop' | 'mobile';

const TIME_ZONE = 'America/Sao_Paulo';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/** Dia da semana (0 = domingo) de um dia de calendário, sem passar pelo fuso. */
function weekdayOf(day: string): number {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

/** Hora de parede de um instante no fuso do app. */
function wallClockAsUtc(instant: number): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
    hourCycle: 'h23',
  }).formatToParts(new Date(instant));
  const value = (type: string): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  return Date.UTC(
    value('year'),
    value('month') - 1,
    value('day'),
    value('hour'),
    value('minute'),
    value('second'),
  );
}

/** Instante UTC de um dia (`AAAA-MM-DD`) e hora (`HH:MM`) de parede em São Paulo. */
function instantOf(day: string, time: string): number {
  const dayParts = day.split('-');
  const timeParts = time.split(':');
  const target = Date.UTC(
    Number(dayParts[0] ?? '0'),
    Number(dayParts[1] ?? '1') - 1,
    Number(dayParts[2] ?? '1'),
    Number(timeParts[0] ?? '0'),
    Number(timeParts[1] ?? '0'),
  );
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

/** Item do feed na tela (linha da agenda ou cartão da Início). */
function feedItem(page: Page, title: string): Locator {
  return page.getByRole('button', { name: new RegExp(escapeRegExp(title)) });
}

/** Abre a visão de agenda no dia pedido, como a busca e a notificação fazem. */
async function openAgenda(page: Page, day: string): Promise<void> {
  await page.goto(`/calendario?view=agenda&data=${day}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
}

/** Painel "Itens desta nota": aba no computador, folha cheia no celular (7.7). */
async function openAttachedPanel(page: Page, viewport: Viewport): Promise<Locator> {
  if (viewport === 'mobile') {
    await page.getByRole('button', { name: 'Itens da nota' }).click();
    const sheet = page.getByRole('dialog', { name: 'Itens desta nota' });
    await expect(sheet).toBeVisible();
    return sheet;
  }
  await page.getByRole('tab', { name: 'Itens da nota' }).click();
  const panel = page.getByRole('region', { name: 'Itens desta nota' });
  await expect(panel).toBeVisible();
  return panel;
}

/** Paleta de comandos aberta pelo botão do cabeçalho: digita e devolve a opção do resultado. */
async function searchInPalette(page: Page, query: string, title: string): Promise<Locator> {
  await page.getByRole('button', { name: /Buscar ou comandar/ }).click();
  const input = page.getByPlaceholder('Para onde vamos?');
  await expect(input).toBeVisible();
  await input.fill(query);
  const option = page.getByRole('option', { name: new RegExp(escapeRegExp(title)) });
  await expect(option).toBeVisible();
  return option;
}

/** Nota com um item de checklist e um parágrafo com bloco fixo (para o lembrete de bloco). */
async function seedNote(
  page: Page,
  title: string,
  checklistText: string,
): Promise<{ id: string; blockId: string; checklistBlockId: string }> {
  const blockId = '3f1c2a54-8f7e-4b1d-9a35-1c2d3e4f5061';
  const checklistBlockId = '3f1c2a54-8f7e-4b1d-9a35-1c2d3e4f5062';
  const created = await apiCreate(page, '/api/v1/pages', {
    title,
    doc: {
      type: 'doc',
      attrs: { version: 1 },
      content: [
        {
          type: 'paragraph',
          attrs: { blockId },
          content: [{ type: 'text', text: 'Parágrafo do lembrete de bloco.' }],
        },
        {
          type: 'taskList',
          attrs: { blockId: '3f1c2a54-8f7e-4b1d-9a35-1c2d3e4f5063' },
          content: [
            {
              type: 'taskItem',
              attrs: { checked: false },
              content: [
                {
                  type: 'paragraph',
                  attrs: { blockId: checklistBlockId },
                  content: [{ type: 'text', text: checklistText }],
                },
              ],
            },
          ],
        },
      ],
    },
  });
  return { id: idFrom(created, 'POST /pages'), blockId, checklistBlockId };
}

/** Rotina ativa hoje, criada pela API (o cartão e os passos já existem quando a tela abre). */
async function seedRoutineToday(page: Page, title: string): Promise<string> {
  const created = await apiCreate(page, '/api/v1/routines', {
    title,
    startTime: '07:00',
    durationMinutes: 30,
    daysOfWeek: [weekdayOf(localDayInput())],
  });
  const id = idFrom(created, 'POST /routines');
  await apiPut(page, `/api/v1/routines/${id}/steps`, {
    baseRevision: 1,
    steps: [{ title: 'Beber água' }, { title: 'Alongar' }],
  });
  return id;
}

function defineFlows(viewport: Viewport): void {
  test.describe('Integrações da fase 2', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('I1: lembrete avulso criado na tela de lembretes aparece no calendário', async ({
      page,
    }) => {
      const title = unique('Ligar para a dentista', viewport);
      const day = localDayInput();

      await page.goto('/');
      const card = page.getByRole('region', { name: 'Lembretes' });
      await card.getByLabel('O que lembrar').fill(title);
      await card.getByLabel('Quando').fill(localDateTimeInput(3 * 60 * 60_000));
      await page.getByRole('button', { name: 'Criar lembrete' }).click();
      await expect(page.getByText('Lembrete criado').first()).toBeVisible();

      await openAgenda(page, day);
      await expect(feedItem(page, title)).toBeVisible();
      await expect(feedItem(page, title)).toHaveAttribute('data-kind', 'reminder');
    });

    test('I2: lembrete de bloco abre a nota no bloco', async ({ page }) => {
      const note = unique('Nota do lembrete', viewport);
      const reminder = unique('Rever o plano', viewport);
      const day = localDayInput();
      const seeded = await seedNote(page, note, 'Comprar tinta');

      await apiCreate(page, '/api/v1/reminders', {
        title: reminder,
        dueAt: instantOf(day, '16:00'),
        entityType: 'page',
        entityId: seeded.id,
        blockId: seeded.blockId,
      });

      await openAgenda(page, day);
      await feedItem(page, reminder).click();

      await page.waitForURL(new RegExp(`/anotacoes/${seeded.id}#b-${seeded.blockId}$`));
      await expect(page.getByRole('textbox', { name: note })).toBeVisible();
      await expect(page.locator(`[data-reminder-block="${seeded.blockId}"]`)).toBeVisible();
    });

    test('I6: item de checklist vira tarefa ligada à nota', async ({ page }) => {
      const note = unique('Nota com checklist', viewport);
      const item = unique('Comprar tinta', viewport);
      const seeded = await seedNote(page, note, item);

      await page.goto(`/anotacoes/${seeded.id}`);
      await expect(page.getByRole('textbox', { name: note })).toBeVisible();

      const panel = await openAttachedPanel(page, viewport);
      await panel.getByRole('button', { name: `Virar tarefa: ${item}` }).click();
      await expect(page.getByText('Tarefa criada a partir do item').first()).toBeVisible();
      await expect(panel.getByText('Já é tarefa').first()).toBeVisible();

      // A tarefa nasce ligada à nota (2.13) e aparece em "Sem data".
      const attached = await page.request.get(`/api/v1/pages/${seeded.id}/attached`);
      expect(attached.ok(), 'GET /pages/:id/attached falhou').toBe(true);
      const body: unknown = await attached.json();
      const tasks = isRecord(body) ? body['tasks'] : undefined;
      expect(isList(tasks) ? tasks.length : 0).toBe(1);

      await page.goto('/calendario/tarefas');
      await page.getByRole('tab', { name: 'Sem data' }).click();
      await expect(page.getByRole('region', { name: 'Sem data' }).getByText(item)).toBeVisible();
    });

    test('I7: a captura rápida da Início cria tarefa para hoje', async ({ page }) => {
      const title = unique('Pão da captura', viewport);

      await page.goto('/');
      const capture = page.getByRole('textbox', { name: 'Captura rápida' });
      await capture.fill(title);
      await page.getByLabel('Guardar em').selectOption('task');
      await page.getByRole('checkbox', { name: 'Para hoje' }).check();
      await page.getByRole('button', { name: 'Guardar' }).click();
      await expect(page.getByText('Tarefa criada').first()).toBeVisible();

      const tasks = page.getByRole('region', { name: 'Tarefas e rotinas do dia' });
      await expect(tasks.getByText(title).first()).toBeVisible();

      await page.goto('/calendario/tarefas');
      await expect(
        page
          .getByRole('region', { name: 'Hoje' })
          .getByRole('checkbox', { name: `Concluir ${title}` }),
      ).toBeVisible();
    });

    test('I8: a busca acha evento, tarefa e rotina e abre o item certo', async ({ page }) => {
      const marker = unique('Roteiro de busca', viewport);
      const day = localDayInput();
      const calendarId = await defaultCalendarId(page);

      const event = await apiCreate(page, '/api/v1/events', {
        calendarId,
        title: `${marker} evento`,
        startAt: instantOf(day, '10:00'),
        endAt: instantOf(day, '11:00'),
        timeZone: TIME_ZONE,
      });
      const task = await apiCreate(page, '/api/v1/tasks', {
        title: `${marker} tarefa`,
        dueDate: day,
      });
      const routine = await apiCreate(page, '/api/v1/routines', {
        title: `${marker} rotina`,
        startTime: '07:00',
        durationMinutes: 30,
        daysOfWeek: [weekdayOf(day)],
      });
      expect(idFrom(event, 'POST /events')).toBeTruthy();
      expect(idFrom(task, 'POST /tasks')).toBeTruthy();
      expect(idFrom(routine, 'POST /routines')).toBeTruthy();

      await page.goto('/');

      // Evento: abre o diálogo de edição com o título da série.
      await (await searchInPalette(page, marker, `${marker} evento`)).click();
      const eventDialog = page.getByRole('dialog', { name: 'Editar evento' });
      await expect(eventDialog).toBeVisible();
      await expect(eventDialog.getByLabel('Título')).toHaveValue(`${marker} evento`);
      await eventDialog.getByRole('button', { name: 'Cancelar' }).click();

      await page.goto('/');
      await (await searchInPalette(page, marker, `${marker} tarefa`)).click();
      const taskDialog = page.getByRole('dialog', { name: 'Editar tarefa' });
      await expect(taskDialog).toBeVisible();
      await expect(taskDialog.getByLabel('Título')).toHaveValue(`${marker} tarefa`);
      await taskDialog.getByRole('button', { name: 'Cancelar' }).click();

      await page.goto('/');
      await (await searchInPalette(page, marker, `${marker} rotina`)).click();
      const routineDialog = page.getByRole('dialog', { name: 'Editar rotina' });
      await expect(routineDialog).toBeVisible();
      await expect(routineDialog.getByLabel('Nome')).toHaveValue(`${marker} rotina`);
    });

    test('I10: a Início mostra evento, tarefa, rotina e lembrete de hoje', async ({ page }) => {
      const day = localDayInput();
      const suffix = unique('hoje', viewport);
      const calendarId = await defaultCalendarId(page);
      const eventTitle = `Compromisso ${suffix}`;
      const taskTitle = `Tarefa ${suffix}`;
      const routineTitle = `Rotina ${suffix}`;
      const reminderTitle = `Lembrete ${suffix}`;

      await apiCreate(page, '/api/v1/events', {
        calendarId,
        title: eventTitle,
        startAt: instantOf(day, '10:00'),
        endAt: instantOf(day, '11:00'),
        timeZone: TIME_ZONE,
      });
      await apiCreate(page, '/api/v1/tasks', {
        title: taskTitle,
        dueAt: instantOf(day, '15:00'),
      });
      await seedRoutineToday(page, routineTitle);
      await apiCreate(page, '/api/v1/reminders', {
        title: reminderTitle,
        dueAt: instantOf(day, '18:00'),
      });

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();

      // O feed é o mesmo do calendário (2.7): os quatro tipos saem dele.
      const agenda = page.getByRole('region', { name: 'Agenda de hoje' });
      await expect(
        agenda.getByRole('button', { name: new RegExp(escapeRegExp(eventTitle)) }),
      ).toBeVisible();
      await expect(
        agenda.getByRole('button', { name: new RegExp(escapeRegExp(taskTitle)) }),
      ).toBeVisible();
      await expect(
        agenda.getByRole('button', { name: new RegExp(escapeRegExp(routineTitle)) }),
      ).toBeVisible();
      await expect(
        agenda.getByRole('button', { name: new RegExp(escapeRegExp(reminderTitle)) }),
      ).toBeVisible();

      // A tarefa e a rotina também aparecem com a caixa de marcar.
      const today = page.getByRole('region', { name: 'Tarefas e rotinas do dia' });
      await expect(today.getByRole('checkbox', { name: `Concluir: ${taskTitle}` })).toBeVisible();
      await expect(today.getByText(routineTitle)).toBeVisible();
      const routineRow = today.getByRole('listitem').filter({ hasText: routineTitle });
      await expect(
        routineRow.getByRole('checkbox', { name: 'Marcar passo: Beber água' }),
      ).toBeVisible();
    });
  });
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam dados no dia de hoje; as capturas visuais do calendário não podem vê-los.',
  );
});

test.describe('no celular', () => {
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
