import path from 'node:path';
import type { Locator, Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  accountRows,
  apiCreate,
  apiGet,
  apiPatch,
  callApi,
  ensureAccount,
  escapeRegExp,
  idFrom,
  isList,
  isRecord,
  localDayInput,
  signIn,
  unique,
} from './helpers.ts';

const TRIP_START = '2027-03-03';
const TRIP_END = '2027-03-09';
const SHORTENED_END = '2027-03-07';
const FLIGHT_START = '2027-03-03T22:40';
const FLIGHT_END = '2027-03-04T01:00';

const STYLE = {
  version: 8,
  sources: {},
  layers: [
    { id: 'e2e-background', type: 'background', paint: { 'background-color': 'rgba(0, 0, 0, 0)' } },
  ],
};

const FIXTURE_PNG = path.join(import.meta.dirname, 'fixtures', 'imagem-e2e.png');
const FIXTURE_PDF = path.join(import.meta.dirname, 'fixtures', 'anexo-e2e.pdf');

type Viewport = 'desktop' | 'mobile';

interface Names {
  readonly trip: string;
  readonly cupola: string;
  readonly area: string;
  readonly tagA: string;
  readonly tagB: string;
  readonly account: string;
  readonly goal: string;
  readonly companion: string;
  readonly itineraryItem: string;
  readonly lateItemA: string;
  readonly lateItemB: string;
  readonly flight: string;
  readonly confirmationCode: string;
}

function namesOf(viewport: Viewport): Names {
  return {
    trip: unique('Lisboa e Porto 2027', viewport),
    cupola: 'Casa',
    area: unique('Lazer', viewport),
    tagA: unique('Viagem em família', viewport),
    tagB: unique('Portugal', viewport),
    account: unique('Conta da viagem', viewport),
    goal: unique('Meta Viagem', viewport),
    companion: unique('Helena Prado', viewport),
    itineraryItem: unique('Miradouro de Santa Luzia', viewport),
    lateItemA: unique('Café no Bolhão', viewport),
    lateItemB: unique('Livraria Lello', viewport),
    flight: unique('Voo TP 123', viewport),
    confirmationCode: 'ABC123',
  };
}

function itemsOf(body: Record<string, unknown>): readonly unknown[] {
  const items = body['items'];
  return isList(items) ? items : [];
}

async function ensureNamed(
  page: Page,
  target: string,
  name: string,
  input: Record<string, unknown> = {},
): Promise<string> {
  const body = await apiGet(page, target);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiCreate(page, target, { name, ...input });
  return idFrom(created, `POST ${target}`);
}

async function ensurePerson(page: Page, name: string): Promise<string> {
  const body = await apiGet(page, `/api/v1/people?q=${encodeURIComponent(name)}&limit=20`);
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['name'] === name && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiCreate(page, '/api/v1/people', { name });
  return idFrom(created, 'POST /people');
}

async function ensureGoal(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/goals?archived=true');
  for (const item of itemsOf(body)) {
    if (isRecord(item) && item['title'] === title && typeof item['id'] === 'string') {
      return item['id'];
    }
  }
  const created = await apiCreate(page, '/api/v1/goals', {
    title,
    kind: 'numeric',
    startValue: 0,
    targetValue: 15_000,
    startDay: localDayInput(),
  });
  return idFrom(created, 'POST /goals');
}

async function explicitInteractions(page: Page, personId: string): Promise<number> {
  const body = await apiGet(page, `/api/v1/people/${personId}/interactions?limit=50`);
  return itemsOf(body).filter((item) => isRecord(item) && item['derived'] === false).length;
}

function tripIdFromUrl(page: Page): string {
  const pathname = new URL(page.url()).pathname;
  const id = pathname.split('/').at(-1) ?? '';
  expect(id.length).toBeGreaterThan(10);
  return id;
}

function textOf(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

function toast(page: Page, text: string): Locator {
  return page.getByText(text).first();
}

function defineFlows(viewport: Viewport): void {
  test.describe('Viagens', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
      await page.route('**/api/v1/map/style.json*', async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify(STYLE),
        });
      });
    });

    test('vive a viagem inteira, da criação ao desfazer da exclusão', async ({
      page,
      pageHealth,
    }) => {
      test.setTimeout(300_000);
      const names = namesOf(viewport);
      const cupolaId = await ensureNamed(page, '/api/v1/cupolas', names.cupola);
      const areaId = await ensureNamed(page, '/api/v1/life-areas', names.area);
      const tagA = await ensureNamed(page, '/api/v1/tags', names.tagA);
      const tagB = await ensureNamed(page, '/api/v1/tags', names.tagB);
      const account = await ensureAccount(
        page,
        accountRows(await apiGet(page, '/api/v1/finance/accounts?archived=true')),
        {
          name: names.account,
          kind: 'checking',
          openingDay: localDayInput(),
          openingBalanceCents: 0,
        },
      );
      const goalId = await ensureGoal(page, names.goal);
      const personId = await ensurePerson(page, names.companion);
      const interactionsBefore = await explicitInteractions(page, personId);

      let tripId = '';
      let reservationId = '';
      let expenseId = '';
      let transactionId = '';

      await test.step('cria a viagem com paradas, capa, área, tags e cúpula', async () => {
        await page.goto('/viagens');
        await expect(page.getByRole('heading', { level: 1, name: 'Viagens' })).toBeVisible();
        await expect(page.getByRole('navigation', { name: 'Seções de viagens' })).toBeVisible();

        await page.getByRole('button', { name: 'Nova viagem' }).first().click();
        await expect(page).toHaveURL(/\/viagens\/nova$/u);
        const dialog = page.getByRole('dialog', { name: 'Nova viagem' });
        await expect(dialog).toBeVisible();

        await dialog.getByLabel('Nome', { exact: true }).fill(names.trip);
        await dialog.getByRole('button', { name: 'Adicionar parada' }).click();
        await dialog.getByRole('button', { name: 'Adicionar parada' }).click();

        const lisbon = dialog.getByRole('group', { name: 'Parada 1' });
        await lisbon.getByLabel('Cidade').fill('Lisboa');
        await lisbon.getByLabel('País').fill('Portugal');
        await lisbon.getByLabel('Chegada').fill(TRIP_START);
        await lisbon.getByLabel('Saída').fill('2027-03-06');

        const porto = dialog.getByRole('group', { name: 'Parada 2' });
        await porto.getByLabel('Cidade').fill('Porto');
        await porto.getByLabel('País').fill('Portugal');
        await porto.getByLabel('Chegada').fill('2027-03-06');
        await porto.getByLabel('Saída').fill(TRIP_END);

        await dialog.getByLabel('Cúpula').selectOption({ label: names.cupola });
        await dialog.getByLabel('Área da vida').selectOption({ label: names.area });
        await dialog.getByLabel('Conta padrão').selectOption({ label: names.account });
        await dialog.getByLabel('Orçamento inicial').fill('12.000,00');
        await dialog.getByRole('checkbox', { name: names.tagA }).check();
        await dialog.getByRole('checkbox', { name: names.tagB }).check();

        await dialog.getByRole('button', { name: 'Criar viagem' }).click();
        await expect(toast(page, 'Viagem criada')).toBeVisible();
        await expect(page.getByRole('heading', { level: 1, name: names.trip })).toBeVisible();
        tripId = tripIdFromUrl(page);

        const detail = await apiGet(page, `/api/v1/travel/trips/${tripId}`);
        expect(detail['startDay']).toBe(TRIP_START);
        expect(detail['endDay']).toBe(TRIP_END);
        expect(detail['days']).toBe(7);
        expect(detail['cupolaId']).toBe(cupolaId);
        expect(detail['lifeAreaId']).toBe(areaId);
        expect(detail['budgetTotalCents']).toBe(1_200_000);
        expect(detail['tagIds']).toEqual(expect.arrayContaining([tagA, tagB]));
        const stops = detail['stops'];
        expect(isList(stops) ? stops.length : 0).toBe(2);
        const pageRef = detail['page'];
        expect(isRecord(pageRef) ? pageRef['title'] : null).toBe(names.trip);

        await apiPatch(page, `/api/v1/travel/trips/${tripId}`, {
          baseRevision: detail['revision'],
          stops: [
            {
              city: 'Lisboa',
              country: 'Portugal',
              countryCode: 'PT',
              startDay: TRIP_START,
              endDay: '2027-03-06',
              lat: 38.7223,
              lon: -9.1393,
            },
            {
              city: 'Porto',
              country: 'Portugal',
              countryCode: 'PT',
              startDay: '2027-03-06',
              endDay: TRIP_END,
              lat: 41.1579,
              lon: -8.6291,
            },
          ],
        });

        await page.reload();
        await page.getByRole('tab', { name: 'Fotos' }).click();
        await expect(page.getByRole('region', { name: 'Fotos' })).toBeVisible();
        await page.locator('#trip-photos-upload').setInputFiles([FIXTURE_PNG, FIXTURE_PNG]);
        await expect(toast(page, '2 fotos enviadas')).toBeVisible();
        await expect(page.getByRole('button', { name: 'Ações de Foto 2 de 2' })).toBeVisible();

        await page.getByRole('button', { name: 'Ações de Foto 2 de 2' }).click();
        await page.getByRole('menuitem', { name: 'Usar como capa' }).click();
        await expect(toast(page, 'Capa alterada')).toBeVisible();

        const photos = await apiGet(page, `/api/v1/travel/trips/${tripId}/photos`);
        const photoItems = itemsOf(photos);
        expect(photoItems.length).toBe(2);
        const secondFileId = isRecord(photoItems[1]) ? photoItems[1]['fileId'] : null;
        await expect
          .poll(async () => (await apiGet(page, `/api/v1/travel/trips/${tripId}`))['coverFileId'])
          .toBe(secondFileId);
        await expect(page.getByText('Capa', { exact: true })).toBeVisible();
      });

      await test.step('arrasta o item de dia, desfaz e move por teclado', async () => {
        await page.getByRole('tab', { name: 'Roteiro' }).click();
        const itinerary = page.getByRole('region', { name: 'Roteiro' });
        await expect(itinerary).toBeVisible();

        await itinerary.getByRole('button', { name: 'Adicionar item' }).first().click();
        const dialog = page.getByRole('dialog', { name: 'Novo item do roteiro' });
        await expect(dialog).toBeVisible();
        await dialog.getByLabel('Título', { exact: true }).fill(names.itineraryItem);
        await dialog.getByLabel('Dia').selectOption('2027-03-04');
        await dialog.getByRole('button', { name: 'Salvar item' }).click();
        await expect(toast(page, 'Item criado')).toBeVisible();

        const day04 = page.getByRole('region', { name: 'Dia 04/03/2027' });
        const day05 = page.getByRole('region', { name: 'Dia 05/03/2027' });
        await expect(day04.getByRole('article', { name: names.itineraryItem })).toBeVisible();

        await day04.getByRole('article', { name: names.itineraryItem }).dragTo(day05);
        await expect(toast(page, 'Item movido')).toBeVisible();
        await expect(day05.getByRole('article', { name: names.itineraryItem })).toBeVisible();
        await expect(itinerary.locator('p[role="status"]')).toHaveText(
          'Item movido para 05/03/2027, posição 1 de 1.',
        );

        await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
        await expect(toast(page, 'Movimento desfeito')).toBeVisible();
        await expect(day04.getByRole('article', { name: names.itineraryItem })).toBeVisible();

        await page.getByRole('button', { name: `Ações de ${names.itineraryItem}` }).click();
        await page.getByRole('menuitem', { name: 'Mover para…' }).click();
        const move = page.getByRole('dialog', { name: 'Mover item' });
        await expect(move).toBeVisible();
        await move.getByRole('radio', { name: 'Mover para 05/03/2027' }).check();
        await move.getByRole('radio', { name: 'Fim do dia' }).check();
        await move.getByRole('button', { name: 'Mover', exact: true }).click();
        await expect(move).toBeHidden();
        await expect(day05.getByRole('article', { name: names.itineraryItem })).toBeVisible();
        await expect(itinerary.locator('p[role="status"]')).toHaveText(
          'Item movido para 05/03/2027, posição 1 de 1.',
        );
      });

      await test.step('encurta a viagem e vê os itens em "Sem dia"', async () => {
        await apiCreate(page, `/api/v1/travel/trips/${tripId}/itinerary`, {
          day: '2027-03-08',
          title: names.lateItemA,
        });
        await apiCreate(page, `/api/v1/travel/trips/${tripId}/itinerary`, {
          day: '2027-03-09',
          title: names.lateItemB,
        });

        await page.reload();
        await expect(
          page.getByRole('region', { name: 'Dia 08/03/2027' }).getByRole('article', {
            name: names.lateItemA,
          }),
        ).toBeVisible();

        await page.getByRole('button', { name: 'Editar', exact: true }).click();
        const dialog = page.getByRole('dialog', { name: 'Editar viagem' });
        await expect(dialog).toBeVisible();
        await dialog
          .getByRole('group', { name: 'Parada 2' })
          .getByLabel('Saída')
          .fill(SHORTENED_END);
        await dialog.getByRole('button', { name: 'Salvar viagem' }).click();
        await expect(toast(page, 'Viagem salva')).toBeVisible();

        const detail = await apiGet(page, `/api/v1/travel/trips/${tripId}`);
        expect(detail['endDay']).toBe(SHORTENED_END);
        await expect
          .poll(async () => {
            const itinerary = await apiGet(page, `/api/v1/travel/trips/${tripId}/itinerary`);
            const undated = itinerary['undated'];
            return isRecord(undated) && isList(undated['items']) ? undated['items'].length : -1;
          })
          .toBe(2);

        const undated = page.getByRole('region', { name: 'Sem dia' });
        await expect(undated.getByRole('article', { name: names.lateItemA })).toBeVisible();
        await expect(undated.getByRole('article', { name: names.lateItemB })).toBeVisible();
        await expect(page.getByRole('region', { name: 'Dia 08/03/2027' })).toHaveCount(0);

        await page.getByRole('tab', { name: 'Visão geral' }).click();
        await expect(page.getByRole('region', { name: 'Avisos', exact: true })).toContainText(
          '2 itens em Sem dia',
        );
      });

      await test.step('cria o voo com fuso, anexo e o vê no roteiro e na agenda', async () => {
        await page.getByRole('tab', { name: 'Reservas' }).click();
        await page.getByRole('button', { name: 'Nova reserva' }).click();
        const dialog = page.getByRole('dialog', { name: 'Nova reserva' });
        await expect(dialog).toBeVisible();
        await dialog.getByLabel('Tipo').selectOption('flight');
        await dialog.getByLabel('Status').selectOption('confirmed');
        await dialog.getByLabel('Título', { exact: true }).fill(names.flight);
        await dialog.getByLabel('Fuso do lugar').selectOption('Europe/Lisbon');
        await dialog.getByLabel('Início', { exact: true }).fill(FLIGHT_START);
        await dialog.getByLabel('Fim', { exact: true }).fill(FLIGHT_END);
        await dialog.getByLabel('Local', { exact: true }).fill('Lisboa');
        await dialog.getByLabel('Código de confirmação').fill(names.confirmationCode);
        await dialog.getByLabel('Valor', { exact: true }).fill('420,00');
        await dialog.getByLabel('Moeda').selectOption('EUR');
        await dialog.getByLabel('Companhia').fill('TAP');
        await dialog.getByLabel('Número do voo').fill('TP123');
        await dialog.getByLabel('Origem').fill('GRU');
        await dialog.getByLabel('Destino').fill('LIS');

        await expect(dialog.getByText('1 EUR = R$ 6,12')).toBeVisible();
        await expect(dialog.getByText('≈ R$ 2.570,40')).toBeVisible();
        await dialog.getByRole('button', { name: 'Nova reserva' }).click();
        await expect(toast(page, 'Reserva criada')).toBeVisible();

        const reservations = await apiGet(page, `/api/v1/travel/trips/${tripId}/reservations`);
        const created = itemsOf(reservations)[0];
        if (!isRecord(created)) throw new Error('A reserva criada não voltou na lista.');
        reservationId = idFrom(created, 'GET /reservations');
        expect(created['timeZone']).toBe('Europe/Lisbon');
        expect(created['amountBrlCents']).toBe(257_040);
        await expect(page.getByText('Reservada', { exact: true }).first()).toBeVisible();

        const row = page.getByRole('article', { name: names.flight });
        await expect(row).toContainText('19:40 para você');
        await expect(row).toContainText('22:40 no lugar');
        await expect(row).toContainText('Confirmada');
        await expect(row).toContainText('Não pago');

        await page.getByRole('button', { name: `Ações de ${names.flight}` }).click();
        await page.getByRole('menuitem', { name: 'Editar reserva' }).click();
        const edit = page.getByRole('dialog', { name: 'Editar reserva' });
        await expect(edit).toBeVisible();
        await edit.getByLabel('Enviar anexo').setInputFiles(FIXTURE_PDF);
        await expect(toast(page, 'Anexo enviado')).toBeVisible();
        await expect(edit.getByTitle('Prévia de anexo-e2e.pdf')).toBeVisible();
        await edit.getByRole('button', { name: 'Fechar', exact: true }).click();
        await expect(edit).toBeHidden();

        await page.getByRole('tab', { name: 'Roteiro' }).click();
        await expect(
          page
            .getByRole('region', { name: 'Dia 03/03/2027' })
            .getByRole('link', { name: `Abrir a reserva ${names.flight}` }),
        ).toBeVisible();

        await page.goto('/calendario?view=agenda&data=2027-03-03');
        const agenda = page.getByRole('region', { name: 'Agenda por dia' });
        const occurrenceButton = agenda
          .getByRole('button', { name: new RegExp(escapeRegExp(names.flight), 'u') })
          .first();
        await expect(occurrenceButton).toBeVisible();
        await expect(occurrenceButton).toHaveAccessibleName(/19:40/u);

        const feed = await apiGet(
          page,
          `/api/v1/agenda/feed?from=${String(Date.UTC(2027, 2, 2))}&to=${String(Date.UTC(2027, 2, 10))}&sources=travel&limit=50`,
        );
        const reservationsInFeed = itemsOf(feed).filter(
          (item) => isRecord(item) && item['kind'] === 'trip_reservation',
        );
        expect(reservationsInFeed.length).toBe(1);
        const occurrence = reservationsInFeed[0];
        if (!isRecord(occurrence)) throw new Error('Ocorrência de reserva sem objeto.');
        expect(occurrence['title']).toBe(`${names.flight} · Lisboa`);
        expect(occurrence['timeZone']).toBe('Europe/Lisbon');
      });

      await test.step('marca o voo como pago com a conta escolhida', async () => {
        await page.goto(`/viagens/${tripId}?aba=reservas`);
        const row = page.getByRole('article', { name: names.flight });
        await expect(row).toBeVisible();
        await page.getByRole('button', { name: `Ações de ${names.flight}` }).click();
        await page.getByRole('menuitem', { name: 'Marcar como pago' }).click();
        const paid = page.getByRole('dialog', { name: 'Marcar como pago' });
        await expect(paid).toBeVisible();
        await paid.getByLabel('Conta do gasto').selectOption({ label: names.account });
        await expect(paid).toContainText('€ 420,00');
        await expect(paid).toContainText('R$ 2.570,40');
        await paid.getByRole('button', { name: 'Marcar como pago', exact: true }).click();
        await expect(toast(page, 'Reserva paga')).toBeVisible();
        await expect(row.getByText('Pago', { exact: true })).toBeVisible();

        const reservations = await apiGet(page, `/api/v1/travel/trips/${tripId}/reservations`);
        const updated = itemsOf(reservations).find(
          (item) => isRecord(item) && item['id'] === reservationId,
        );
        if (!isRecord(updated)) throw new Error('A reserva paga não voltou na lista.');
        expect(updated['paid']).toBe(true);
        expenseId = textOf(updated['paidExpenseId']);
        expect(expenseId.length).toBeGreaterThan(10);

        const expenses = await apiGet(page, `/api/v1/travel/trips/${tripId}/expenses`);
        const expense = itemsOf(expenses).find(
          (item) => isRecord(item) && item['id'] === expenseId,
        );
        if (!isRecord(expense)) throw new Error('O gasto da reserva paga não voltou.');
        expect(expense['brlCents']).toBe(257_040);
        expect(expense['category']).toBe('transport');
        expect(expense['rateScaled']).toBe(612_000_000);
        expect(expense['accountId']).toBe(account.id);
        transactionId = textOf(expense['transactionId']);
        expect(transactionId.length).toBeGreaterThan(10);
      });

      await test.step('abre o orçamento com planejado, realizado e a meta ligada', async () => {
        await page.goto(`/viagens/${tripId}?aba=orcamento`);
        await expect(page.getByRole('heading', { name: 'Orçamento da viagem' })).toBeVisible();

        await page.getByRole('button', { name: 'Editar orçamento' }).click();
        const dialog = page.getByRole('dialog', { name: 'Editar orçamento' });
        await expect(dialog).toBeVisible();
        await dialog.getByLabel('Orçamento total').fill('12.000,00');
        await dialog.getByLabel('Transporte').fill('1.200,00');
        await dialog.getByRole('button', { name: 'Salvar orçamento' }).click();
        await expect(toast(page, 'Orçamento salvo')).toBeVisible();

        const table = page.getByRole('table', { name: 'Orçamento por categoria' });
        const transport = table.getByRole('row', { name: /Transporte/u });
        await expect(transport).toContainText('1.200,00');
        await expect(transport).toContainText('2.570,40');

        const budget = await apiGet(page, `/api/v1/travel/trips/${tripId}/budget`);
        expect(budget['plannedCents']).toBe(120_000);
        expect(budget['realizedCents']).toBe(257_040);
        expect(budget['totalCents']).toBe(1_200_000);

        await page.getByLabel('Meta', { exact: true }).selectOption(goalId);
        await page.getByRole('button', { name: 'Ligar meta' }).click();
        await expect(toast(page, 'Meta ligada')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Meta ligada' })).toBeVisible();
        await expect(page.getByRole('link', { name: 'Ver meta' })).toBeVisible();
      });

      await test.step('vê o lançamento no extrato com o selo e o filtro Viagens', async () => {
        await page.goto('/financas/lancamentos');
        await expect(page.getByRole('heading', { level: 1, name: 'Lançamentos' })).toBeVisible();
        await page.getByRole('combobox', { name: 'Viagens' }).selectOption('1');
        await expect(page.getByRole('combobox', { name: 'Viagem' })).toBeVisible();

        const badge = page.getByRole('link', { name: `✈ ${names.trip}` });
        await expect(badge).toBeVisible();
        const row = badge.locator('xpath=ancestor::li[1]');
        await expect(row).toContainText('€ 420,00 a R$ 6,12');
        await expect(row).toContainText('R$ 2.570,40');

        await page.getByRole('button', { name: `Editar ${names.flight}`, exact: true }).click();
        const readOnly = page.getByRole('dialog', { name: 'Lançamento de viagem' });
        await expect(readOnly).toBeVisible();
        await expect(readOnly.getByRole('link', { name: 'Editar na viagem' })).toBeVisible();
        await expect(readOnly.getByRole('button', { name: /Salvar/u })).toHaveCount(0);
        await readOnly.getByRole('button', { name: 'Fechar', exact: true }).click();

        const blocked = await callApi(
          page,
          'PATCH',
          `/api/v1/finance/transactions/${transactionId}`,
          {
            baseRevision: 1,
            description: 'Outra descrição',
          },
        );
        expect(blocked.status).toBe(409);
        expect(JSON.stringify(blocked.body)).toContain('Edite esse gasto na viagem.');
      });

      await test.step('marca três itens da checklist e transforma um em tarefa', async () => {
        await page.goto(`/viagens/${tripId}?aba=checklists`);
        const mala = page.getByRole('region', { name: 'Mala' });
        await expect(mala).toBeVisible();
        await expect(mala).toContainText('0 de 5');
        await page.getByRole('checkbox', { name: 'Marcar Documentos', exact: true }).click();
        await page.getByRole('checkbox', { name: 'Marcar Remédios', exact: true }).click();
        await page.getByRole('checkbox', { name: 'Marcar Carregadores', exact: true }).click();
        await expect(mala).toContainText('3 de 5');

        await page.getByRole('button', { name: 'Ações de Documentos', exact: true }).click();
        await page.getByRole('menuitem', { name: 'Transformar em tarefa' }).click();
        const confirm = page.getByRole('alertdialog', { name: 'Transformar em tarefa?' });
        await expect(confirm).toBeVisible();
        await confirm.getByRole('button', { name: 'Transformar em tarefa' }).click();
        await expect(toast(page, 'Tarefa criada')).toBeVisible();
        await expect(page.getByRole('link', { name: 'Abrir a tarefa' })).toBeVisible();

        const checklists = await apiGet(page, `/api/v1/travel/trips/${tripId}/checklists`);
        const first = itemsOf(checklists).find((item) => isRecord(item) && item['name'] === 'Mala');
        if (!isRecord(first)) throw new Error('A checklist Mala não voltou.');
        expect(first['checkedCount']).toBe(3);
        expect(first['itemCount']).toBe(5);
      });

      await test.step('escreve no diário e acha a nota pela viagem', async () => {
        await page.goto(`/viagens/${tripId}?aba=visao`);
        const diary = page.getByRole('region', { name: 'Diário' });
        await expect(diary).toBeVisible();
        await diary.getByRole('link', { name: 'Abrir o diário' }).click();
        const editor = page.getByRole('textbox', { name: names.trip });
        await expect(editor).toBeVisible();
        await editor.click();
        await page.keyboard.type('Chegamos de manhã e o dia rendeu.');
        await expect(
          page.getByRole('status').filter({ hasText: /^(Salvo|Salvando…)$/u }),
        ).toHaveText('Salvo', { timeout: 20_000 });

        await page.goto(`/viagens/${tripId}?aba=visao`);
        await expect(page.getByRole('region', { name: 'Diário' })).toContainText(names.trip);
        await expect(page.getByRole('link', { name: 'Abrir o diário' })).toBeVisible();
      });

      await test.step('liga a companheira e a vê no detalhe da pessoa', async () => {
        await page.goto(`/viagens/${tripId}?aba=visao`);
        const companions = page.getByRole('region', { name: 'Companheiros' });
        await expect(companions).toBeVisible();
        await companions.getByLabel('Buscar pessoas para adicionar').fill(names.companion);
        await companions
          .getByRole('button', { name: new RegExp(escapeRegExp(names.companion), 'u') })
          .click();
        await expect(
          companions.getByRole('link', { name: new RegExp(escapeRegExp(names.companion), 'u') }),
        ).toBeVisible();

        const detail = await apiGet(page, `/api/v1/travel/trips/${tripId}`);
        const companionsInTrip = detail['companions'];
        expect(
          isList(companionsInTrip)
            ? companionsInTrip.filter((item) => isRecord(item) && item['id'] === personId).length
            : 0,
        ).toBe(1);

        await page.goto(`/pessoas/${personId}`);
        const trips = page.getByRole('region', { name: 'Viagens' });
        await expect(trips).toBeVisible();
        await expect(trips.getByRole('link', { name: names.trip })).toBeVisible();
        expect(await explicitInteractions(page, personId)).toBe(interactionsBefore);
      });

      await test.step('desliga os recursos online e vê o globo só com contornos', async () => {
        await page.goto('/configuracoes/online');
        const online = page.getByRole('switch', { name: 'Recursos online' });
        await expect(online).toBeChecked();
        await online.click();
        await expect(page.getByText('Recursos online: desligado')).toBeVisible();

        const detail = await apiGet(page, `/api/v1/travel/trips/${tripId}`);
        await apiPatch(page, `/api/v1/travel/trips/${tripId}`, {
          baseRevision: detail['revision'],
          stops: [
            {
              city: 'Lisboa',
              country: 'Portugal',
              countryCode: 'PT',
              startDay: TRIP_START,
              endDay: '2027-03-06',
              lat: 38.7223,
              lon: -9.1393,
            },
            {
              city: 'Porto',
              country: 'Portugal',
              countryCode: 'PT',
              startDay: '2027-03-06',
              endDay: SHORTENED_END,
              lat: 41.1579,
              lon: -8.6291,
            },
          ],
        });

        await page.goto(`/viagens/${tripId}?aba=mapa`);
        await expect(page.getByText('Mapa detalhado desligado nos Ajustes')).toBeVisible();
        await expect(page.getByLabel('Buscar lugar')).toHaveCount(0);
        const stops = page.getByRole('region', { name: 'Paradas' });
        await expect(stops.getByRole('link', { name: 'Abrir no mapa' })).toHaveCount(2);
        await expect(stops.getByRole('link', { name: 'Abrir no mapa' }).first()).toHaveAttribute(
          'href',
          /^https:\/\/www\.openstreetmap\.org\/\?mlat=/u,
        );

        const geocode = await page.request.get('/api/v1/travel/geocode?q=Sintra');
        expect(geocode.status()).toBe(409);
        const style = await page.request.get('/api/v1/map/style.json');
        expect(style.status()).toBe(409);

        await page.goto('/configuracoes/online');
        await page.getByRole('switch', { name: 'Recursos online' }).click();
        await expect(page.getByText('Recursos online: ligado')).toBeVisible();
      });

      await test.step('busca "Sintra" com Enter e adiciona a "Quero conhecer"', async () => {
        await page.goto('/viagens/quero-conhecer');
        const search = page.getByLabel('Buscar lugar');
        await expect(search).toBeVisible();
        await search.fill('Sintra');
        await search.press('Enter');
        await page.getByRole('button', { name: 'Ir para Sintra' }).click();
        const card = page.getByRole('region', { name: 'Lugar' });
        await expect(card).toBeVisible();
        await expect(card).toContainText('Sintra, Portugal');
        await card.getByRole('button', { name: 'Adicionar a Quero conhecer' }).click();
        await expect(toast(page, 'Lugar adicionado a Quero conhecer')).toBeVisible();

        const wishlist = await apiGet(page, '/api/v1/travel/places?kind=wish');
        const sintra = itemsOf(wishlist).find(
          (item) => isRecord(item) && item['name'] === 'Sintra',
        );
        if (!isRecord(sintra)) throw new Error('Sintra não entrou em Quero conhecer.');
        expect(sintra['countryCode']).toBe('PT');
        expect(typeof sintra['lat']).toBe('number');
        await expect(page.getByRole('region', { name: 'Quero conhecer' })).toContainText('Sintra');
      });

      await test.step('marca um lugar visitado e vê a contagem', async () => {
        await page.goto('/viagens/quero-conhecer');
        const search = page.getByLabel('Buscar lugar');
        await search.fill('Sintra');
        await search.press('Enter');
        await page.getByRole('button', { name: 'Ir para Sintra' }).click();
        const card = page.getByRole('region', { name: 'Lugar' });
        await expect(card).toContainText('Sintra, Portugal');
        await card.getByRole('button', { name: 'Marcar como visitado' }).click();
        await expect(toast(page, 'Lugar marcado como visitado')).toBeVisible();

        await page.goto('/viagens/por-onde-andei');
        await expect(page.getByRole('heading', { level: 1, name: 'Por onde andei' })).toBeVisible();
        await expect(page.getByText('1 país, 1 cidade')).toBeVisible();
        await expect(page.getByRole('region', { name: 'Linha do tempo' })).toContainText('Sintra');

        const timeline = await apiGet(page, '/api/v1/travel/places/timeline');
        expect(timeline['countryCount']).toBe(1);
        expect(timeline['cityCount']).toBe(1);
      });

      await test.step('vê o cartão de embarque na Início', async () => {
        await page.goto('/');
        const pass = page.getByRole('region', { name: 'Próxima viagem' });
        await expect(pass).toBeVisible();
        await expect(pass).toContainText('LIS');
        await expect(pass).toContainText('GRU');
        await expect(pass).toContainText(names.trip);
        await expect(pass).toContainText(names.flight);
        await expect(
          pass.getByRole('img', { name: 'Checklist Mala: 3 de 5 itens prontos' }),
        ).toBeVisible();
        await expect(pass.getByRole('link', { name: 'Abrir viagem' })).toBeVisible();
      });

      await test.step('acha a reserva pelo código no Ctrl+K', async () => {
        await page.goto('/');
        await expect(page.getByRole('region', { name: 'Próxima viagem' })).toBeVisible();
        await page.keyboard.press('Control+k');
        const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
        await expect(palette).toBeVisible();
        const input = palette.getByPlaceholder('Para onde vamos?');
        await expect(input).toBeFocused();
        await input.fill(names.confirmationCode);
        await page
          .getByRole('option', { name: new RegExp(escapeRegExp(names.flight), 'u') })
          .click();
        await expect(page).toHaveURL(
          new RegExp(`/viagens/${tripId}\\?aba=reservas&reserva=${reservationId}$`, 'u'),
        );
        await expect(page.getByRole('dialog', { name: 'Editar reserva' })).toBeVisible();
      });

      await test.step('apaga a viagem com o diálogo de impacto e desfaz', async () => {
        await page.goto(`/viagens/${tripId}`);
        await page.getByRole('button', { name: 'Ações da viagem' }).click();
        await page.getByRole('menuitem', { name: 'Excluir viagem' }).click();
        const dialog = page.getByRole('alertdialog', { name: 'Excluir viagem' });
        await expect(dialog).toBeVisible();
        await expect(dialog).toContainText('1 reserva');
        await expect(dialog).toContainText('1 gasto');
        await expect(dialog).toContainText('2 fotos');
        await expect(dialog).toContainText('3 itens de roteiro');
        await expect(dialog).toContainText('2 checklists');
        await expect(dialog).toContainText('Total gasto: R$ 2.570,40.');
        await expect(dialog).toContainText(
          'Os lançamentos saem do Finanças. A nota do diário fica.',
        );
        await dialog.getByRole('button', { name: 'Excluir viagem' }).click();
        await expect(toast(page, 'Viagem excluída')).toBeVisible();
        await expect(page).toHaveURL(/\/viagens$/u);

        await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
        await expect(toast(page, 'Viagem restaurada')).toBeVisible();
        await expect
          .poll(async () => {
            const response = await page.request.get(`/api/v1/travel/trips/${tripId}`);
            return response.status();
          })
          .toBe(200);

        const transactions = await apiGet(
          page,
          `/api/v1/finance/transactions?from=${localDayInput(-7 * 86_400_000)}&to=${localDayInput()}&travel=1&limit=20`,
        );
        expect(
          itemsOf(transactions).filter((item) => isRecord(item) && item['id'] === transactionId)
            .length,
        ).toBe(1);
      });

      expect(pageHealth.cspViolations, 'violações de CSP na jornada').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros no console na jornada').toEqual([]);
      expect(pageHealth.foreignRequests, 'requisições para fora do app').toEqual([]);
    });
  });
}

test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'a jornada cria a viagem e os lançamentos; a visão de computador roda aqui com viewport próprio.',
  );
});

test.describe('no computador (1280 px)', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
