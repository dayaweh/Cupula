import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';
import { CLIENT_NAME } from './ia-comum.mjs';

export const name = 'ia-atividade';
export const description =
  'Atividade da IA com o selo do cliente, filtros Escrita e Pedido e Desfazer de uma escrita';

const CREATED_NOTE = 'Lista de compras QA';
const CREATED_TASK = 'Levar o carro à revisão QA';

async function findNote(page, title) {
  const found = await apiExpect(
    page,
    'GET',
    `/api/v1/pages/link-targets?q=${encodeURIComponent(title)}`,
    200,
  );
  return (found.body.items ?? []).find((item) => item.title === title) ?? null;
}

export async function run({ page, state, flowDir }) {
  const artifacts = [];
  await ensureVault(page, state);
  const note = await findNote(page, CREATED_NOTE);
  if (note === null) throw new Error('A nota criada pela IA não existe.');
  const noteRow = () =>
    page
      .getByRole('main')
      .getByRole('listitem')
      .filter({ has: page.locator(`a[href="/anotacoes/${note.id}"]`) });

  await page.goto(`${state.url}/ia/atividade`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Atividade da IA' })).toBeVisible();
  const main = page.getByRole('main');
  await expect(noteRow()).toBeVisible();
  await expect(noteRow()).toContainText(CLIENT_NAME);
  const titleShownInRow = ((await noteRow().textContent()) ?? '').includes(CREATED_NOTE);
  const taskTitleShown = (await main.getByText(CREATED_TASK).count()) > 0;
  artifacts.push(...(await capture(page, flowDir, '01-atividade-tudo')));
  const all = await apiExpect(page, 'GET', '/api/v1/ai/activity', 200);
  artifacts.push(saveApi(flowDir, '02-api-atividade', 'GET /api/v1/ai/activity', all));

  const kind = page.getByLabel('Tipo');
  await kind.selectOption({ label: 'Escrita' });
  await expect(noteRow()).toBeVisible();
  const writeRows = await main.getByRole('button', { name: /^Desfazer: /u }).count();
  await expect(main.getByText(/^Leu /u)).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '03-filtro-escrita')));

  const undo = noteRow().getByRole('button', { name: /^Desfazer: /u });
  await expect(undo).toBeVisible();
  await undo.focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Ação desfeita').first()).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '04-desfeito')));
  const stillThere = (await findNote(page, CREATED_NOTE)) !== null;
  if (stillThere) throw new Error('Desfazer não removeu a nota criada pela IA.');

  await kind.selectOption({ label: 'Pedido' });
  await expect(main.getByText(/Pediu para apagar a tarefa/u).first()).toBeVisible();
  await expect(main.getByRole('listitem').filter({ hasText: /^Escrita/u })).toHaveCount(0);
  const approvalRows = await main.getByText(/Pediu para /u).count();
  artifacts.push(...(await capture(page, flowDir, '05-filtro-pedido')));
  const approvals = await apiExpect(page, 'GET', '/api/v1/ai/activity?kind=approval', 200);
  artifacts.push(
    saveApi(
      flowDir,
      '06-api-atividade-pedidos',
      'GET /api/v1/ai/activity?kind=approval',
      approvals,
    ),
  );

  return {
    artifacts,
    summary: {
      writeRows,
      approvalRows,
      noteRemovedByUndo: !stillThere,
      titleShownInRow,
      taskTitleShown,
    },
  };
}
