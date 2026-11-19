/**
 * Projetos a 360 px: detalhe, calendário e visão Tarefas em coluna, sem rolagem lateral, no
 * claro e no escuro. O quadro em 360 é a lista (o roteador manda `/projetos` para
 * `/projetos/lista`), já provado em `projetos`.
 */
import { expect } from '@playwright/test';
import { localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault } from './common.mjs';

export const name = 'projetos-360';
export const description = 'detalhe, calendário e Tarefas a 360 px, claro e escuro';

function addDays(day, amount) {
  const parts = day.split('-');
  return new Date(
    Date.UTC(
      Number(parts[0] ?? '0'),
      Number(parts[1] ?? '1') - 1,
      Number(parts[2] ?? '1') + amount,
    ),
  )
    .toISOString()
    .slice(0, 10);
}

async function assertNoSideScroll(page, where) {
  const size = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (size.scrollWidth > size.innerWidth) {
    throw new Error(`${where} rola para o lado: ${size.scrollWidth} > ${size.innerWidth}`);
  }
  return size;
}

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const today = localDayInput();
  const dueDay = addDays(today, 14);
  await ensureVault(page, state);
  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === `Casa QA ${suffix}`);
  if (cupola === undefined) throw new Error('A cúpula da prova não existe.');
  const list = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupola.id)}&view=list`,
    200,
  );
  const project = (list.body.items ?? []).find(
    (item) => item.name === `Reforma da cozinha ${suffix}`,
  );
  if (project === undefined) throw new Error('O projeto da prova não existe.');

  await page.setViewportSize({ width: 360, height: 800 });
  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'light' });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.goto(`${state.url}/projetos/${project.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: project.name })).toBeVisible();
  const detailSize = await assertNoSideScroll(page, 'O detalhe em 360');
  const artifacts = await capture(page, flowDir, '50-detalhe-360-claro');

  await page.goto(`${state.url}/calendario?view=agenda&data=${dueDay}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Agenda por dia' })).toBeVisible({
    timeout: 20_000,
  });
  await expect(
    page
      .getByRole('button', { name: new RegExp(`^dia inteiro, .*${suffix}.* projeto$`, 'u') })
      .first(),
  ).toBeVisible({ timeout: 20_000 });
  const calendarSize = await assertNoSideScroll(page, 'O calendário em 360');
  artifacts.push(...(await capture(page, flowDir, '51-calendario-360')));

  await page.goto(`${state.url}/projetos/tarefas`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
  const tasksSize = await assertNoSideScroll(page, 'A visão Tarefas em 360');
  artifacts.push(...(await capture(page, flowDir, '52-tarefas-360')));

  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'dark' });
  await page.goto(`${state.url}/projetos/${project.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  artifacts.push(...(await capture(page, flowDir, '53-detalhe-360-escuro')));
  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'light' });

  return {
    artifacts,
    summary: {
      projectId: project.id,
      detailSize,
      calendarSize,
      tasksSize,
    },
  };
}
