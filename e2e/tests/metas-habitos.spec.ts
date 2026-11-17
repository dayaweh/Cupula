import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.ts';
import {
  apiCreate,
  apiGet,
  apiPut,
  idFrom,
  isList,
  isRecord,
  localDayInput,
  patchSettings,
  signIn,
  unique,
} from './helpers.ts';

/**
 * Fluxo do critério de pronto de Metas e Hábitos (contrato da fase 4, seções 1, 7 e 9.5/F2,
 * achados QA-4-01, QA-4-02 e QA-4-03): criar o hábito de quantidade "Beber água, 3 L, todo dia,
 * +250 ml" e registrar pela Início com um toque (com desfazer), ver a sequência e o calor
 * mudarem no detalhe; criar "Ler, 20 páginas, 5× por semana" e a semana contar com registro
 * retroativo; criar a meta "Ler 600 páginas até março" alimentada pelo hábito (soma) e ver
 * percentual, ritmo e projeção; criar uma meta por marcos e concluir os marcos; avaliar a Roda
 * da Vida do mês e ver o radar; ver os hábitos fora da grade por padrão e dentro com "Hábitos"
 * ligado na barra lateral, e na visão Agenda com o valor, clicando para abrir o detalhe.
 *
 * O que é pré-requisito entra pela API; o que o teste precisa provar — o diálogo de criação, o
 * toque da Início, o aviso de desfazer, o registro retroativo, o marco, o radar — é feito na
 * tela, com os mesmos controles que a pessoa usa. As conferências de valor consultam a API
 * porque "a soma do dia e o percentual da meta" são afirmações sobre o servidor (2.3 e 2.6).
 *
 * Relógio real: a sequência atual e o "hoje" do servidor precisam coincidir (2.5). O dia é o do
 * fuso do usuário (`America/Sao_Paulo`, o mesmo do projeto do Playwright), como em todo o app.
 *
 * Os fluxos rodam no projeto `mobile` (o último da configuração), como `calendario.spec.ts`:
 * criam hábitos, metas e avaliações, e as baselines visuais de `90`/`92`/`94` não podem vê-los.
 */

type Viewport = 'desktop' | 'mobile';

const TIME_ZONE = 'America/Sao_Paulo';

/* ------------------------------------------------------------------------------------------------
 * Datas, números e textos
 * ---------------------------------------------------------------------------------------------- */

function addDays(day: string, amount: number): string {
  const parts = day.split('-');
  const date = new Date(
    Date.UTC(
      Number(parts[0] ?? '0'),
      Number(parts[1] ?? '1') - 1,
      Number(parts[2] ?? '1') + amount,
    ),
  );
  return date.toISOString().slice(0, 10);
}

/** Dia da semana (0 = domingo) de uma chave, sem passar pelo fuso. */
function weekdayOf(day: string): number {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

/** Primeiro dia da semana: a semana do app começa no domingo (`weekStartsOn` padrão, 2.4). */
function startOfWeek(day: string): string {
  return addDays(day, -weekdayOf(day));
}

/** `sexta-feira, 13 de novembro de 2026`, igual ao `formatDayLong` das telas de hábito. */
function formatDayLong(day: string, timeZone: string): string {
  const parts = day.split('-');
  const instant = Date.UTC(
    Number(parts[0] ?? '0'),
    Number(parts[1] ?? '1') - 1,
    Number(parts[2] ?? '1'),
    12,
  );
  return new Intl.DateTimeFormat('pt-BR', { timeZone, dateStyle: 'full' }).format(
    new Date(instant),
  );
}

/** Rótulo do mês corrente como a Roda da Vida o escreve: `novembro de 2026`. */
function currentMonthLabel(): string {
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: TIME_ZONE,
    month: 'long',
    year: 'numeric',
  }).format(new Date());
}

/** Próximo 31 de março a partir de `day` (o prazo da meta "Ler 600 páginas até março"). */
function nextMarch31(day: string): string {
  const year = Number(day.slice(0, 4));
  const thisYear = `${String(year)}-03-31`;
  return thisYear >= day ? thisYear : `${String(year + 1)}-03-31`;
}

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/gu, '\\$&');
}

/* ------------------------------------------------------------------------------------------------
 * Leitura e semeadura pela API
 * ---------------------------------------------------------------------------------------------- */

interface NamedRow {
  readonly id: string;
  readonly title: string;
}

/** Itens `{ id, title }` de uma lista da API, conferidos em tempo de execução. */
function namedRows(body: Record<string, unknown>, what: string): NamedRow[] {
  const items = body['items'];
  if (!isList(items)) throw new Error(`Resposta de ${what} sem lista de itens.`);
  const rows: NamedRow[] = [];
  for (const item of items) {
    if (!isRecord(item)) continue;
    const id = item['id'];
    const title = item['title'];
    if (typeof id === 'string' && typeof title === 'string') rows.push({ id, title });
  }
  return rows;
}

/** Id do hábito pelo título (a lista inclui arquivados, para o caso de execuções antigas). */
async function habitIdByTitle(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/habits?archived=true');
  const found = namedRows(body, 'GET /habits').find((row) => row.title === title);
  if (found === undefined) throw new Error('O hábito do teste não apareceu na lista.');
  return found.id;
}

/** Id da meta pelo título. */
async function goalIdByTitle(page: Page, title: string): Promise<string> {
  const body = await apiGet(page, '/api/v1/goals?archived=true');
  const found = namedRows(body, 'GET /goals').find((row) => row.title === title);
  if (found === undefined) throw new Error('A meta do teste não apareceu na lista.');
  return found.id;
}

interface HabitSeed {
  readonly title: string;
  readonly kind: 'check' | 'quantity';
  readonly frequency: 'daily' | 'weekly';
  readonly startDay: string;
  readonly target?: number | undefined;
  readonly unit?: string | undefined;
  readonly step?: number | undefined;
}

/** Cria o hábito pela API quando ele ainda não existe (pré-requisito de outra tela). */
async function ensureHabit(page: Page, seed: HabitSeed): Promise<string> {
  const body = await apiGet(page, '/api/v1/habits?archived=true');
  const existing = namedRows(body, 'GET /habits').find((row) => row.title === seed.title);
  if (existing !== undefined) return existing.id;

  const input: Record<string, unknown> = {
    title: seed.title,
    kind: seed.kind,
    frequency: seed.frequency,
    startDay: seed.startDay,
  };
  if (seed.target !== undefined) input['target'] = seed.target;
  if (seed.unit !== undefined) input['unit'] = seed.unit;
  if (seed.step !== undefined) input['step'] = seed.step;
  const created = await apiCreate(page, '/api/v1/habits', input);
  return idFrom(created, 'POST /habits');
}

/** Valor absoluto de um dia (o mesmo `PUT` do editor de registro retroativo, 5.1). */
async function setLog(page: Page, habitId: string, day: string, value: number): Promise<void> {
  await apiPut(page, `/api/v1/habits/${habitId}/logs/${day}`, { value });
}

interface SeedResult {
  readonly habitId: string;
}

/**
 * O hábito "Ler" do critério: 20 páginas, 5× por semana, começando há sete dias, com 20 páginas
 * hoje e 25 ontem. Idempotente: se ele já foi criado pelo fluxo da tela, só confere os valores.
 */
async function ensureReadingHabit(page: Page, title: string, today: string): Promise<SeedResult> {
  const habitId = await ensureHabit(page, {
    title,
    kind: 'quantity',
    frequency: 'weekly',
    startDay: addDays(today, -7),
    target: 20,
    unit: 'páginas',
    step: 20,
  });
  await setLog(page, habitId, today, 20);
  await setLog(page, habitId, addDays(today, -1), 25);
  return { habitId };
}

/* ------------------------------------------------------------------------------------------------
 * Diálogos (o que o teste precisa provar na tela)
 * ---------------------------------------------------------------------------------------------- */

interface QuantityHabitForm {
  readonly title: string;
  readonly target: string;
  readonly unit: string;
  readonly step: string;
  readonly frequency: 'daily' | 'weekly';
  readonly timesPerWeek?: string;
  readonly startDay?: string;
}

/** Cria um hábito de quantidade pelo diálogo "Novo hábito" da lista. */
async function createQuantityHabit(page: Page, form: QuantityHabitForm): Promise<void> {
  await page.goto('/metas/habitos');
  await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
  await page.getByRole('button', { name: 'Novo hábito' }).click();

  const dialog = page.getByRole('dialog', { name: 'Novo hábito' });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel('Nome').fill(form.title);
  await dialog.getByLabel('Tipo').selectOption('quantity');
  await dialog.getByLabel('Meta do dia').fill(form.target);
  await dialog.getByLabel('Unidade').fill(form.unit);
  await dialog.getByLabel('Incremento do toque').fill(form.step);
  await dialog.getByLabel('Frequência').selectOption(form.frequency);
  if (form.frequency === 'weekly') {
    await dialog.getByLabel('Vezes por semana').fill(form.timesPerWeek ?? '5');
  }
  if (form.startDay !== undefined) {
    await dialog.getByLabel('Começa em').fill(form.startDay);
  }
  await dialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Hábito criado').first()).toBeVisible();
  await expect(dialog).toBeHidden();
}

/* ------------------------------------------------------------------------------------------------
 * Fluxos
 * ---------------------------------------------------------------------------------------------- */

function defineFlows(viewport: Viewport): void {
  test.describe('Metas e hábitos', () => {
    test.beforeEach(async ({ page }) => {
      await signIn(page);
    });

    test('cria o hábito de quantidade e registra pela Início, vendo sequência e calor', async ({
      page,
    }) => {
      const today = localDayInput();
      const title = unique('Beber água', viewport);

      await createQuantityHabit(page, {
        title,
        target: '3',
        unit: 'L',
        step: '0.25',
        frequency: 'daily',
      });
      const habitId = await habitIdByTitle(page, title);

      // Antes de registrar: sem sequência e com o dia de hoje vazio no calor. Em pt-BR o
      // plural de zero é o singular ("0 dia"), como no resto do app.
      await page.goto(`/metas/habitos/${habitId}`);
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
      await expect(page.getByText('Sequência atual').locator('..')).toContainText('0 dia');
      await expect(
        page.locator(`rect[aria-label="${formatDayLong(today, TIME_ZONE)}: 0 de 3 L"]`),
      ).toHaveCount(1);

      // Um toque na Início registra +250 ml, com aviso e desfazer (7.3 e I2).
      await page.goto('/');
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      const card = page.getByRole('region', { name: 'Hábitos de hoje' });
      const item = card.locator(`[data-habit="${habitId}"]`);
      await expect(item).toContainText('0/3 L');

      await item.getByRole('button', { name: `Registrar 0,25 L em ${title}` }).click();
      await expect(item).toContainText('0,25/3 L');
      await expect(page.getByText(`Registro salvo: ${title}`).first()).toBeVisible();

      await page
        .getByRole('button', { name: /^Desfazer/ })
        .first()
        .click();
      await expect(item).toContainText('0/3 L');
      const afterUndo = await apiGet(page, `/api/v1/habits/today?day=${today}`);
      const undoItems = afterUndo['items'];
      if (!isList(undoItems)) throw new Error('GET /habits/today sem lista de itens.');
      const undone = undoItems.find((entry) => isRecord(entry) && entry['habitId'] === habitId);
      expect(isRecord(undone) ? undone['value'] : undefined).toBe(0);

      // O dia inteiro entra pelo mesmo serviço (registro retroativo aceita hoje): a sequência
      // passa a 1 dia e a célula de hoje no calor mostra 3 de 3 L.
      await page.goto(`/metas/habitos/${habitId}`);
      const retroForm = page
        .locator('form')
        .filter({ has: page.getByRole('button', { name: 'Salvar o dia' }) });
      await retroForm.getByLabel('Dia', { exact: true }).fill(today);
      await retroForm.getByLabel('Valor do dia').fill('3');
      await retroForm.getByRole('button', { name: 'Salvar o dia' }).click();
      await expect(page.getByText('Dia registrado').first()).toBeVisible();

      await expect(page.getByText('Sequência atual').locator('..')).toContainText('1 dia');
      await expect(page.getByText('Recorde').locator('..')).toContainText('1 dia');
      await expect(page.getByText('Cumprido').first()).toBeVisible();
      await expect(
        page.locator(`rect[aria-label="${formatDayLong(today, TIME_ZONE)}: 3 de 3 L"]`),
      ).toHaveCount(1);
      // As taxas saem da série do servidor: o hábito começou hoje, então é 1 de 1 nas janelas.
      await expect(page.getByText('1 de 1').first()).toBeVisible();
    });

    test('cria o hábito semanal e a semana conta com registro retroativo', async ({ page }) => {
      const today = localDayInput();
      const title = unique('Ler páginas', viewport);
      const startDay = addDays(today, -7);

      await createQuantityHabit(page, {
        title,
        target: '20',
        unit: 'páginas',
        step: '20',
        frequency: 'weekly',
        timesPerWeek: '5',
        startDay,
      });
      const habitId = await habitIdByTitle(page, title);

      // A aba Hoje mostra a semana do hábito: 0 de 5 antes de qualquer registro.
      await page.goto('/metas');
      await expect(page.getByRole('heading', { level: 2, name: 'Hoje' })).toBeVisible();
      const item = page.locator(`[data-habit="${habitId}"]`);
      await expect(item).toContainText('0 de 5 nesta semana');

      await item.getByRole('button', { name: `Registrar 20 páginas em ${title}` }).click();
      await expect(item).toContainText('1 de 5 nesta semana');

      // Retroativo: ontem conta para a semana corrente quando ontem está nela (o domingo é o
      // primeiro dia da semana do app, 2.4); quando hoje é domingo, só o dia de hoje existe.
      const retroDay = addDays(today, -1);
      const retroInWeek = retroDay >= startOfWeek(today);
      await page.goto(`/metas/habitos/${habitId}`);
      const retroForm = page
        .locator('form')
        .filter({ has: page.getByRole('button', { name: 'Salvar o dia' }) });
      await retroForm.getByLabel('Dia', { exact: true }).fill(retroDay);
      await retroForm.getByLabel('Valor do dia').fill('25');
      await retroForm.getByRole('button', { name: 'Salvar o dia' }).click();
      await expect(page.getByText('Dia registrado').first()).toBeVisible();

      const weekDone = retroInWeek ? 2 : 1;
      await expect(page.getByText(`${String(weekDone)} de 5 nesta semana`).first()).toBeVisible();
      await expect(
        page.locator(`rect[aria-label="${formatDayLong(retroDay, TIME_ZONE)}: 25 de 20 páginas"]`),
      ).toHaveCount(1);

      // Dia futuro é recusado na própria tela, antes de qualquer escrita (4.2).
      await retroForm.getByLabel('Dia', { exact: true }).fill(addDays(today, 1));
      await retroForm.getByLabel('Valor do dia').fill('20');
      await retroForm.getByRole('button', { name: 'Salvar o dia' }).click();
      await expect(page.getByText('Não dá para registrar um dia futuro.')).toBeVisible();
    });

    test('cria a meta alimentada pelo hábito e vê percentual, ritmo e projeção', async ({
      page,
    }) => {
      const today = localDayInput();
      const habitTitle = unique('Ler páginas', viewport);
      const { habitId } = await ensureReadingHabit(page, habitTitle, today);
      const goalTitle = unique('Ler 600 páginas até março', viewport);

      await page.goto('/metas/metas');
      await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
      await page.getByRole('button', { name: 'Nova meta' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova meta' });
      await expect(dialog).toBeVisible();
      await dialog.getByRole('radio', { name: 'Numérica' }).check();
      await dialog.getByLabel('Título').fill(goalTitle);
      await dialog.getByLabel('Unidade').fill('páginas');
      await dialog.getByLabel('Valor inicial').fill('0');
      await dialog.getByLabel('Valor alvo').fill('600');
      await dialog.getByLabel('Fonte do progresso').selectOption('habit');
      await dialog.getByLabel('O que contar').selectOption('sum');
      await dialog.getByLabel('Hábito').selectOption({ label: habitTitle });
      await dialog.getByLabel('Início').fill(addDays(today, -7));
      await dialog.getByLabel('Prazo').fill(nextMarch31(today));
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Meta criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const goalId = await goalIdByTitle(page, goalTitle);
      // A meta lê o hábito: 20 páginas de hoje + 25 de ontem = 45 (2.6).
      const goal = await apiGet(page, `/api/v1/goals/${goalId}`);
      const progress = goal['progress'];
      expect(isRecord(progress) ? progress['currentValue'] : undefined).toBe(45);

      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByRole('heading', { level: 1, name: goalTitle })).toBeVisible();
      await expect(page.getByText('45 páginas de 600 páginas')).toBeVisible();
      await expect(page.getByText('8%').first()).toBeVisible();
      await expect(page.getByText(`Esta meta lê o hábito ${habitTitle}.`)).toBeVisible();
      await expect(page.getByText('Conta: Soma das quantidades.')).toBeVisible();
      await expect(page.getByText('Chegada prevista').locator('..').locator('dd')).toHaveText(
        /^\d{2}\/\d{2}\/\d{4}$/u,
      );
      // Gráfico real × ritmo ideal com descrição acessível (7.2).
      await expect(
        page.getByRole('img', { name: `Progresso real e ritmo ideal de ${goalTitle}` }),
      ).toBeVisible();

      // I4: registrar o hábito muda a meta, sem tocar na meta.
      await page.goto('/metas');
      const item = page.locator(`[data-habit="${habitId}"]`);
      await item.getByRole('button', { name: `Registrar 20 páginas em ${habitTitle}` }).click();
      // Passar da meta é permitido e o valor real fica guardado (2.3): 20 + 20.
      await expect(item).toContainText('40/20 páginas');
      const updated = await apiGet(page, `/api/v1/goals/${goalId}/progress`);
      expect(updated['currentValue']).toBe(65);
      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByText('65 páginas de 600 páginas')).toBeVisible();
    });

    test('cria a meta por marcos e conclui os marcos', async ({ page }) => {
      const today = localDayInput();
      const title = unique('Reformar a varanda', viewport);

      await page.goto('/metas/metas');
      await page.getByRole('button', { name: 'Nova meta' }).click();
      const dialog = page.getByRole('dialog', { name: 'Nova meta' });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel('Título').fill(title);
      await dialog.getByRole('radio', { name: 'Por marcos' }).check();
      await dialog.getByLabel('Início').fill(today);
      await dialog.getByRole('button', { name: 'Salvar' }).click();
      await expect(page.getByText('Meta criada').first()).toBeVisible();
      await expect(dialog).toBeHidden();

      const goalId = await goalIdByTitle(page, title);
      await page.goto(`/metas/metas/${goalId}`);
      await expect(page.getByRole('heading', { level: 1, name: title })).toBeVisible();
      await expect(page.getByText('Nenhum marco ainda. Crie o primeiro.')).toBeVisible();

      // Criar os três marcos pela tela: o servidor devolve a meta inteira e o cliente aplica
      // no cache (QA-4-01) — o contador anda sem recarregar a página.
      for (const milestone of ['Orçamento', 'Obra', 'Material']) {
        await page.getByLabel('Marco').fill(milestone);
        await page.getByRole('button', { name: 'Adicionar', exact: true }).click();
        await expect(page.getByText(milestone, { exact: true }).first()).toBeVisible();
      }
      await expect(page.getByText('0 de 3 marcos').first()).toBeVisible();

      await page.getByRole('checkbox', { name: 'Concluir Orçamento' }).click();
      await expect(page.getByText('1 de 3 marcos').first()).toBeVisible();
      await page.getByRole('checkbox', { name: 'Concluir Obra' }).click();
      await expect(page.getByText('2 de 3 marcos').first()).toBeVisible();
      await expect(page.getByText('67%').first()).toBeVisible();
      // Sem prazo, o status é "Sem prazo" (2.6); nada de erro no caminho (QA-4-01).
      await expect(page.getByText('Sem prazo').first()).toBeVisible();
      await expect(page.getByText('Não deu para salvar o marco')).toHaveCount(0);

      await page.getByRole('checkbox', { name: 'Concluir Material' }).click();
      await expect(page.getByText('3 de 3 marcos').first()).toBeVisible();
      await expect(page.getByText('Concluída').first()).toBeVisible();
      await expect(page.getByText('100%').first()).toBeVisible();

      // Reabrir um marco desfaz a conclusão sem recarregar (2.6 e 4.3).
      await page.getByRole('checkbox', { name: 'Reabrir Material' }).click();
      await expect(page.getByText('2 de 3 marcos').first()).toBeVisible();
      await expect(page.getByText('Sem prazo').first()).toBeVisible();
    });

    test('avalia a Roda da Vida do mês e vê o radar', async ({ page }) => {
      const areas = await apiGet(page, '/api/v1/life-areas');
      const items = areas['items'];
      if (!isList(items)) throw new Error('GET /life-areas sem lista de itens.');
      const names: string[] = [];
      for (const item of items) {
        if (!isRecord(item)) continue;
        const name = item['name'];
        if (typeof name === 'string') names.push(name);
      }
      expect(names.length).toBeGreaterThanOrEqual(3);
      // O radar exige pelo menos três eixos (`MIN_AXES` do `RadarChart`): três áreas com nota.
      const chosen = names.slice(0, 3);

      await page.goto('/metas/roda-da-vida');
      await expect(page.getByRole('heading', { level: 1, name: 'Roda da Vida' })).toBeVisible();
      await expect(page.getByText('Avaliação do mês').first()).toBeVisible();

      // Três áreas com nota: 8, 6 e 4, média 6. `Home` zera o controle antes, para a captura
      // não depender de uma avaliação anterior do mesmo cofre.
      const scores = [8, 6, 4];
      for (let index = 0; index < chosen.length; index += 1) {
        const slider = page.getByRole('slider', { name: `Nota de ${chosen[index] ?? ''}` });
        await slider.focus();
        await slider.press('Home');
        const score = scores[index] ?? 0;
        for (let step = 0; step < score; step += 1) {
          await slider.press('ArrowRight');
        }
        await expect(slider).toHaveAttribute('aria-valuenow', String(score));
      }

      await page.getByRole('button', { name: 'Salvar avaliação' }).click();
      await expect(page.getByText('Avaliação salva').first()).toBeVisible();

      const month = currentMonthLabel();
      const radar = page.getByRole('region', { name: 'Radar do mês' });
      await expect(
        radar.getByRole('img', { name: `Roda da Vida de ${month}: 3 áreas avaliadas, média 6.` }),
      ).toBeVisible();
      // O mês seguinte não existe para avaliar (2.7).
      await expect(page.getByRole('button', { name: 'Mês seguinte' })).toBeDisabled();
      // A tabela equivalente do radar (7.2) abre e fecha pelo botão.
      await radar.getByRole('button', { name: 'Ver como tabela' }).click();
      await expect(radar.getByRole('table')).toBeVisible();
      await radar.getByRole('button', { name: 'Ver como gráfico' }).click();
      await expect(radar.getByRole('table')).toHaveCount(0);
    });

    test('mostra os hábitos na agenda conforme a fonte e abre o detalhe pelo item', async ({
      page,
    }) => {
      const today = localDayInput();
      const title = unique('Beber água na agenda', viewport);
      const habitId = await ensureHabit(page, {
        title,
        kind: 'quantity',
        frequency: 'daily',
        startDay: today,
        target: 3,
        unit: 'L',
        step: 0.25,
      });
      await setLog(page, habitId, today, 1.5);

      // Padrão da decisão 14: hábitos escondidos na grade (settings explícito e desligado).
      const settings = await apiGet(page, '/api/v1/settings');
      const calendar = settings['calendar'];
      expect(isRecord(calendar) ? calendar['habitsInGrid'] : undefined).toBe(false);

      await page.goto(`/calendario?view=month&data=${today}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      // A fonte da grade é medida pelo resumo do período no `aria-live` (7.6): ele conta o que
      // a visão recebeu. O chip de um dia específico depende da paginação do feed (outros
      // testes deixam dezenas de itens no mês) e não serve de prova aqui.
      const monthSummary = page
        .getByRole('region', { name: 'Mês' })
        .locator('p[aria-live="polite"]')
        .first();
      await expect(monthSummary).not.toContainText(/hábito/iu);
      if (viewport === 'mobile') {
        // Em 360 px o mês é uma lista de dias: o nome do dia traz o resumo (7.7).
        const dayButton = page.locator(`button[data-day="${today}"]`);
        await expect(dayButton).not.toHaveAttribute('aria-label', /hábito/iu);
      }

      // A fonte "Hábitos" da barra lateral liga o chip na grade (a visão Agenda mostra sempre).
      // No celular a barra vive num painel: o mesmo controle, aberto pelo botão do calendário.
      if (viewport === 'mobile') {
        await page.getByRole('button', { name: 'Abrir calendários e fontes' }).click();
        await expect(page.getByRole('dialog', { name: 'Calendários e fontes' })).toBeVisible();
      }
      const sidebar =
        viewport === 'mobile'
          ? page.getByRole('dialog', { name: 'Calendários e fontes' })
          : page.locator('aside');
      const source = sidebar.getByRole('checkbox', { name: /^Hábitos/ });
      await expect(source).not.toBeChecked();
      // A caixa é controlada pelo servidor: o estado só vira depois do `PATCH /settings`. Um
      // `click()` e a espera do valor novo evitam o `check()`, que cobra o estado no mesmo tick.
      await source.click();
      await expect(source).toBeChecked();
      if (viewport === 'mobile') {
        await page.keyboard.press('Escape');
        await expect(page.getByRole('dialog', { name: 'Calendários e fontes' })).toBeHidden();
      }

      if (viewport === 'mobile') {
        await expect(page.locator(`button[data-day="${today}"]`)).toHaveAttribute(
          'aria-label',
          /hábito/iu,
        );
      }
      await expect(monthSummary).toContainText(/hábito/iu);
      const saved = await apiGet(page, '/api/v1/settings');
      const savedCalendar = saved['calendar'];
      expect(isRecord(savedCalendar) ? savedCalendar['habitsInGrid'] : undefined).toBe(true);

      // Desligar devolve o padrão: nada de hábito na grade.
      if (viewport === 'desktop') {
        await source.click();
        await expect(source).not.toBeChecked();
        await expect(monthSummary).not.toContainText(/hábito/iu);
      } else {
        await patchSettings(page, { calendar: { habitsInGrid: false } });
      }
      const restored = await apiGet(page, '/api/v1/settings');
      const restoredCalendar = restored['calendar'];
      expect(isRecord(restoredCalendar) ? restoredCalendar['habitsInGrid'] : undefined).toBe(false);

      // Na visão Agenda o item é de dia inteiro e mostra o valor (1,5/3 L); o clique abre o
      // detalhe do hábito (QA-4-02).
      await page.goto(`/calendario?view=agenda&data=${today}`);
      await expect(page.getByRole('region', { name: 'Agenda por dia' })).toBeVisible();
      const agendaItem = page.getByRole('button', {
        name: new RegExp(`^dia inteiro, ${escapeRegExp(title)}, hábito, 1,5/3 L$`, 'u'),
      });
      await expect(agendaItem).toBeVisible();
      await agendaItem.click();
      await expect(page).toHaveURL(new RegExp(`/metas/habitos/${habitId}$`, 'u'));
      await expect(page.getByRole('heading', { level: 2, name: title })).toBeVisible();
    });

    test('não mostra erro de CSP em nenhuma tela de Metas e Hábitos nem no calendário', async ({
      page,
      pageHealth,
    }) => {
      const today = localDayInput();
      const habitId = await ensureHabit(page, {
        title: unique('Hábito sem CSP', viewport),
        kind: 'check',
        frequency: 'daily',
        startDay: today,
      });
      const goal = await apiCreate(page, '/api/v1/goals', {
        title: unique('Meta sem CSP', viewport),
        kind: 'boolean',
        startDay: today,
      });
      const goalId = idFrom(goal, 'POST /goals');

      const navigation = page.getByRole('navigation', { name: 'Seções de Metas e Hábitos' });
      for (const route of [
        '/metas',
        `/metas/habitos/${habitId}`,
        `/metas/metas/${goalId}`,
        '/metas/roda-da-vida',
      ]) {
        await page.goto(route);
        await expect(navigation).toBeVisible();
        await expect(
          page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' }),
        ).toBeVisible();
        expect(pageHealth.cspViolations, `violação de CSP em ${route}`).toEqual([]);
      }

      // QA-4-03: o FullCalendar injeta um `@font-face` antes de o adaptador removê-lo; a
      // requisição `data:` bate na CSP (`font-src 'self'`) e aparecia no console.
      await page.goto(`/calendario?view=month&data=${today}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
      await expect(page.getByRole('tab', { name: 'Agenda' })).toBeVisible();
      expect(pageHealth.cspViolations, 'violação de CSP em /calendario').toEqual([]);
      expect(pageHealth.consoleErrors, 'erros de console em /calendario').toEqual([]);
    });
  });
}

// O projeto `mobile` é o último da configuração: os fluxos rodam nele para não mexer no cofre
// que as capturas visuais veem.
test.beforeEach(({}, testInfo) => {
  test.skip(
    testInfo.project.name !== 'mobile',
    'os fluxos criam hábitos, metas e avaliações que mudariam as capturas visuais de ' +
      'Metas e Hábitos; a visão de computador roda aqui com viewport próprio.',
  );
});

test.describe('no celular', () => {
  defineFlows('mobile');
});

test.describe('no computador', () => {
  test.use({ viewport: { width: 1280, height: 800 }, isMobile: false, hasTouch: false });
  defineFlows('desktop');
});
