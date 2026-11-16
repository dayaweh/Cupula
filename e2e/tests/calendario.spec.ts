import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  defaultCalendarId,
  idFrom,
  isList,
  isRecord,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

/**
 * Fluxo do critério de pronto do calendário (contrato da fase 2, seção 1 e 9.6/F2, achado
 * REV-2-08): criar evento recorrente semanal, arrastar na semana (assume "só este", com aviso e
 * desfazer), editar "só este", apagar "este e os próximos", criar tarefa, concluir a recorrente
 * e vê-la voltar, montar rotina com três passos e marcar dois.
 *
 * O que é pré-requisito (uma série com `COUNT`, um calendário) entra pela API; o que o teste
 * precisa provar — o diálogo, o arrasto, o diálogo de escopo, a caixa do passo — é feito na
 * tela, com os mesmos controles que a pessoa usa. As leituras de conferência usam a API porque
 * "só esta ocorrência mudou" é uma afirmação sobre a série, não sobre um pixel.
 *
 * Os dois tamanhos de tela rodam no projeto `mobile` (o último da configuração), como em
 * `notes.spec.ts`: os fluxos criam dezenas de entradas em Atividades e no feed, e as capturas
 * visuais de `90`/`92` não podem vê-las.
 */

type Viewport = 'desktop' | 'mobile';

const TIME_ZONE = 'America/Sao_Paulo';

/** Códigos do `RRULE` por dia da semana (domingo = 0), como o editor grava. */
const RRULE_DAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'] as const;

/** Rótulos curtos dos dias no editor de rotina (`calendar.routines.days.*`). */
const WEEKDAY_LABELS = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'] as const;

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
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
  const value = (type: string): number => {
    return Number(parts.find((part) => part.type === type)?.value ?? '0');
  };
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
  const year = Number(dayParts[0] ?? '0');
  const month = Number(dayParts[1] ?? '1');
  const dayOfMonth = Number(dayParts[2] ?? '1');
  const hour = Number(timeParts[0] ?? '0');
  const minute = Number(timeParts[1] ?? '0');
  const target = Date.UTC(year, month - 1, dayOfMonth, hour, minute);
  let guess = target;
  for (let pass = 0; pass < 3; pass += 1) {
    const offset = target - wallClockAsUtc(guess);
    if (offset === 0) break;
    guess += offset;
  }
  return guess;
}

/** Valor de `<input type="datetime-local">` para um dia e hora de parede. */
function dateTimeInput(day: string, time: string): string {
  return `${day}T${time}`;
}

/** Dia da semana (0 = domingo) de um dia de calendário, sem passar pelo fuso. */
function weekdayOf(day: string): number {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

/** Soma dias a um dia de calendário. */
function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  );
  date.setUTCDate(date.getUTCDate() + amount);
  return date.toISOString().slice(0, 10);
}

/** Item do feed na tela (chip da grade, linha da agenda ou cartão da Início). */
function feedItem(page: Page, title: string): Locator {
  return page.getByRole('button', { name: new RegExp(escapeRegExp(title)) });
}

/** Abre o calendário numa visão e num dia, como os links da busca e da notificação fazem. */
async function openCalendar(page: Page, view: 'month' | 'week' | 'day' | 'agenda', day: string) {
  await page.goto(`/calendario?view=${view}&data=${day}`);
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByRole('tab', { name: 'Agenda' })).toBeVisible();
}

/** Cria uma série semanal pelo diálogo "Novo evento" e devolve o título usado. */
async function createWeeklyEvent(
  page: Page,
  title: string,
  day: string,
  time: string,
): Promise<void> {
  await openCalendar(page, 'agenda', day);

  await page.getByRole('button', { name: 'Novo evento' }).click();
  const dialog = page.getByRole('dialog', { name: 'Novo evento' });
  await expect(dialog).toBeVisible();

  await dialog.getByLabel('Título').fill(title);
  await dialog.getByLabel('Início', { exact: true }).fill(dateTimeInput(day, time));
  const endHour = `${(Number(time.slice(0, 2)) + 1).toString().padStart(2, '0')}:00`;
  await dialog.getByLabel('Fim', { exact: true }).fill(dateTimeInput(day, endHour));
  await dialog.getByLabel('Repetição').selectOption('weekly');
  await dialog.getByRole('button', { name: 'Salvar' }).click();

  await expect(page.getByText('Evento criado').first()).toBeVisible();
  await expect(dialog).toBeHidden();
}

/** Série semanal criada pela API: base do "só este" e do "este e os próximos". */
async function seedWeeklySeries(
  page: Page,
  title: string,
  firstDay: string,
  count = 6,
): Promise<string> {
  const calendarId = await defaultCalendarId(page);
  const created = await apiCreate(page, '/api/v1/events', {
    calendarId,
    title,
    startAt: instantOf(firstDay, '09:00'),
    endAt: instantOf(firstDay, '10:00'),
    timeZone: TIME_ZONE,
    rrule: `FREQ=WEEKLY;BYDAY=${RRULE_DAYS[weekdayOf(firstDay)] ?? 'MO'};COUNT=${String(count)}`,
  });
  return idFrom(created, 'POST /events');
}

/** Ocorrências no feed de eventos, por intervalo (a mesma rota que as telas leem). */
async function feedTitles(page: Page, from: number, to: number): Promise<string[]> {
  const response = await page.request.get(
    `/api/v1/agenda/feed?from=${String(from)}&to=${String(to)}&sources=events&limit=100`,
  );
  expect(response.ok(), 'GET /agenda/feed falhou').toBe(true);
  const body: unknown = await response.json();
  if (!isRecord(body)) return [];
  const items = body['items'];
  if (!isList(items)) return [];
  const titles: string[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const title = item['title'];
    if (typeof title === 'string') titles.push(title);
  }
  return titles;
}

/** Diálogo de escopo (2.10): escolhe a resposta e confirma. */
async function chooseScope(
  page: Page,
  intent: 'Alterar a repetição' | 'Apagar da repetição',
  scope: 'Só este' | 'Este e os próximos' | 'Todos',
  confirm: 'Alterar' | 'Apagar',
): Promise<void> {
  const dialog = page.getByRole('alertdialog', { name: intent });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('radio', { name: new RegExp(`^${scope}`) }).check();
  await dialog.getByRole('button', { name: confirm }).click();
}

function defineFlows(viewport: Viewport): void {
  test.describe('Calendário', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('cria evento recorrente semanal pelo diálogo e o vê em todas as semanas', async ({
      page,
    }) => {
      const day = localDayInput();
      const title = unique('Reunião de equipe', viewport);
      await createWeeklyEvent(page, title, day, '09:00');

      // A série aparece no dia criado e nas semanas seguintes (agenda = 31 dias por página).
      await expect(feedItem(page, title).first()).toBeVisible();
      const from = instantOf(day, '00:00');
      const titles = await feedTitles(page, from, from + 25 * 24 * 60 * 60_000);
      expect(titles.filter((item) => item === title).length).toBeGreaterThanOrEqual(3);
    });

    // O gesto de arrastar é do ponteiro fino e a grade de horários só existe a partir de
    // 640 px (7.7): no celular o caminho é abrir o item e mudar por lá.
    if (viewport === 'desktop') {
      test('arrasta na semana, assume "só este" com aviso e desfaz', async ({ page }) => {
        const day = localDayInput();
        const title = unique('Compromisso do arrasto', viewport);
        // 13:00 é um horário sem outro item da suíte: o chip fica sozinho na coluna e o
        // ponteiro acerta o evento do teste, não um vizinho empilhado.
        await createWeeklyEvent(page, title, day, '13:00');

        await page.goto(`/calendario?view=week&data=${day}`);
        const event = page.locator('.fc-event').filter({ hasText: title }).first();
        await expect(event).toBeVisible();
        await event.scrollIntoViewIfNeeded();

        const source = await event.boundingBox();
        expect(source, 'o evento precisa estar desenhado na grade').not.toBeNull();
        if (source === null) return;

        // O evento tem uma hora de altura: descer duas alturas e meia o coloca no horário
        // seguinte, na mesma coluna do dia. Não depende de classe interna do FullCalendar.
        await page.mouse.move(source.x + source.width / 2, source.y + source.height / 2);
        await page.mouse.down();
        await page.mouse.move(source.x + source.width / 2, source.y + source.height * 2.5, {
          steps: 12,
        });
        await page.mouse.up();

        // Série: o gesto vale para a ocorrência e o aviso explica como mudar a série inteira.
        await expect(page.getByText('Mudei só esta ocorrência').first()).toBeVisible();
        await expect(page.getByText(/Para alterar a série toda/).first()).toBeVisible();
        await expect(page.locator('[data-drag-announcement]')).toContainText('movido para');

        await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
        await expect(page.getByText('Mudança desfeita').first()).toBeVisible();
        await expect(page.locator('[data-drag-announcement]')).toContainText('de volta para');
      });
    }

    test('edita só este pelo diálogo de escopo e o resto da série fica como estava', async ({
      page,
    }) => {
      const day = localDayInput();
      const title = unique('Série semanal do só este', viewport);
      const seriesId = await seedWeeklySeries(page, title, day);
      const edited = `${title} (só este)`;

      // A visão de agenda é a via acessível oficial (7.6): linhas simples, sem a camada de
      // eventos da grade interceptando o clique.
      await openCalendar(page, 'agenda', day);
      await feedItem(page, title).first().click();

      const dialog = page.getByRole('dialog', { name: 'Editar evento' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('Esta é uma ocorrência de uma série')).toBeVisible();
      await dialog.getByLabel('Título').fill(edited);
      await dialog.getByRole('button', { name: 'Salvar' }).click();

      await chooseScope(page, 'Alterar a repetição', 'Só este', 'Alterar');
      await expect(page.getByText('Evento salvo').first()).toBeVisible();

      // A ocorrência de hoje mudou e as outras continuam com o título da série.
      await expect(feedItem(page, edited).first()).toBeVisible();
      const detail = await page.request.get(
        `/api/v1/events/${seriesId}?from=${String(instantOf(day, '00:00'))}&to=${String(
          instantOf(addDays(day, 7), '00:00'),
        )}`,
      );
      expect(detail.ok(), 'GET /events/:id falhou').toBe(true);
      const body: unknown = await detail.json();
      const exceptions = isRecord(body) ? body['exceptions'] : undefined;
      expect(isList(exceptions) ? exceptions.length : 0).toBe(1);

      await openCalendar(page, 'agenda', addDays(day, 7));
      await expect(feedItem(page, title).first()).toBeVisible();
      await expect(feedItem(page, edited)).toHaveCount(0);
    });

    test('apaga este e os próximos e as ocorrências seguintes somem', async ({ page }) => {
      const day = localDayInput();
      const title = unique('Série semanal apagada', viewport);
      await seedWeeklySeries(page, title, day);
      const cutoff = addDays(day, 14);

      await openCalendar(page, 'agenda', cutoff);
      await feedItem(page, title).first().click();
      const dialog = page.getByRole('dialog', { name: 'Editar evento' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('button', { name: 'Excluir evento' }).click();

      await chooseScope(page, 'Apagar da repetição', 'Este e os próximos', 'Apagar');
      await expect(page.getByText('Evento excluído').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      // Sobram só as ocorrências anteriores ao corte (hoje e a da semana que vem).
      const from = instantOf(day, '00:00');
      const titles = await feedTitles(page, from, from + 55 * 24 * 60 * 60_000);
      expect(titles.filter((item) => item === title)).toHaveLength(2);
    });

    test('cria tarefa, conclui uma recorrente e ela volta na data seguinte', async ({ page }) => {
      const day = localDayInput();
      const recurring = unique('Tomar o remédio', viewport);
      const quick = unique('Comprar pão', viewport);

      await page.goto('/calendario/tarefas');
      await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();

      // Recorrente pelo formulário (a captura rápida não tem repetição).
      await page.getByRole('button', { name: 'Nova tarefa' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova tarefa' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Título').fill(recurring);
      await dialog.getByLabel('Prazo').selectOption('day');
      await dialog.getByLabel('Data').fill(day);
      await dialog.getByLabel('Repetição').selectOption('daily');
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText(`Tarefa criada: ${recurring}.`).first()).toBeVisible();

      // A captura rápida cria a tarefa de hoje.
      const quickAdd = page.getByRole('textbox', { name: 'Adicionar tarefa' });
      await quickAdd.fill(quick);
      await quickAdd.press('Enter');
      await expect(page.getByText(`Tarefa criada: ${quick}.`).first()).toBeVisible();

      const today = page.getByRole('region', { name: 'Hoje' });
      await expect(today.getByRole('checkbox', { name: `Concluir ${recurring}` })).toBeVisible();
      await expect(today.getByRole('checkbox', { name: `Concluir ${quick}` })).toBeVisible();

      // Concluir a recorrente rola o prazo: ela sai de Hoje e aparece em Próximos.
      await today.getByRole('checkbox', { name: `Concluir ${recurring}` }).click();
      await expect(
        page.getByText(new RegExp(`Tarefa concluída: ${escapeRegExp(recurring)}`)).first(),
      ).toBeAttached();
      await expect(today.getByRole('checkbox', { name: `Concluir ${recurring}` })).toBeHidden();

      await page.getByRole('tab', { name: 'Próximos' }).click();
      const upcoming = page.getByRole('region', { name: 'Próximos' });
      await expect(upcoming.getByRole('checkbox', { name: `Concluir ${recurring}` })).toBeVisible();
    });

    test('monta rotina com três passos e marca dois hoje', async ({ page }) => {
      const title = unique('Rotina da manhã', viewport);
      const steps = ['Alongar', 'Beber água', 'Journaling'];

      await page.goto('/calendario/rotinas');
      await expect(page.getByRole('heading', { level: 1, name: 'Rotinas' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova rotina' }).click();

      const dialog = page.getByRole('dialog', { name: 'Nova rotina' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Nome').fill(title);
      await dialog.getByLabel('Horário de início').fill('07:00');

      // O dia de hoje precisa estar entre os dias da rotina para ela aparecer no "Hoje".
      const dayLabel = WEEKDAY_LABELS[weekdayOf(localDayInput())] ?? 'seg';
      const weekdayBox = dialog.getByRole('checkbox', { name: dayLabel, exact: true });
      await expect(weekdayBox).toBeVisible();
      await weekdayBox.check();

      for (const [index, step] of steps.entries()) {
        await dialog.getByRole('button', { name: 'Adicionar passo' }).click();
        await dialog.getByLabel(`Passo ${String(index + 1)}`, { exact: true }).fill(step);
      }
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Rotina criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const card = page.getByRole('region', { name: title });
      await expect(card).toBeVisible();
      await expect(card.getByText('0 de 3 passos', { exact: true })).toBeVisible();

      await card.getByRole('checkbox', { name: steps[0] ?? '', exact: true }).click();
      await expect(
        card.getByRole('checkbox', { name: steps[0] ?? '', exact: true }),
      ).toHaveAttribute('aria-checked', 'true');
      await card.getByRole('checkbox', { name: steps[1] ?? '', exact: true }).click();
      await expect(card.getByText('2 de 3 passos', { exact: true })).toBeVisible();
      await expect(
        card.getByRole('checkbox', { name: steps[2] ?? '', exact: true }),
      ).not.toBeChecked();
    });

    test('a Início mostra a agenda de hoje com o evento criado', async ({ page }) => {
      const day = localDayInput();
      const title = unique('Compromisso da Início', viewport);
      await createWeeklyEvent(page, title, day, '09:00');

      await page.goto('/');
      await expect(
        page.getByRole('heading', { name: /^(Bom dia|Boa tarde|Boa noite)\.$/ }),
      ).toBeVisible();
      const agenda = page.getByRole('region', { name: 'Agenda de hoje' });
      await expect(
        agenda.getByRole('button', { name: new RegExp(escapeRegExp(title)) }).first(),
      ).toBeVisible();
      await expect(agenda.getByText(/\d+ eventos?/).first()).toBeVisible();
    });
  });
}

// O projeto `mobile` é o último da configuração: os fluxos rodam nele para não mexer no feed e
// no histórico de Atividades que as capturas visuais veriam.
test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam eventos, tarefas e rotinas que mudariam as capturas visuais do ' +
      'calendário; a visão de computador roda aqui com viewport próprio.',
  );
});

test.describe('no celular', () => {
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
