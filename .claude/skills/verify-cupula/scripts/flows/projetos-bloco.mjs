/**
 * Projetos — o bloco de tempo concluído: arrastar a tarefa para a grade, criar o bloco e
 * concluí-la; o bloco fica e a Agenda diz, em texto e ícone, que a tarefa já foi feita.
 *
 * Prova o ciclo da 2.7 que a parte 2 deixou pronta; o bloco e a conclusão são os daquela
 * passada (mesmo cofre e mesmo run).
 */
import { expect } from '@playwright/test';
import { localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault } from './common.mjs';

export const name = 'projetos-bloco';
export const description = 'bloco de tempo de uma tarefa concluída na agenda do projeto';

function weekdayOf(day) {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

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

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const cupolaName = `Casa QA ${suffix}`;
  const projectName = `Reforma da cozinha ${suffix}`;
  const today = localDayInput();
  const blockDay = addDays(today, (3 - weekdayOf(today) + 7) % 7);

  await ensureVault(page, state);
  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === cupolaName);
  if (cupola === undefined) throw new Error(`A cúpula "${cupolaName}" não existe.`);
  const list = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupola.id)}&view=list`,
    200,
  );
  const project = (list.body.items ?? []).find((item) => item.name === projectName);
  if (project === undefined) throw new Error(`O projeto "${projectName}" não existe.`);
  const tasks = await apiExpect(page, 'GET', `/api/v1/projects/${project.id}/tasks`, 200);
  const blockTask = (tasks.body.groups ?? [])
    .flatMap((group) => group.tasks ?? [])
    .find((task) => task.title === 'Falar com o pedreiro');
  if (blockTask === undefined) throw new Error('A tarefa do bloco não existe no projeto.');
  if (blockTask.status !== 'done') throw new Error('A tarefa do bloco deveria estar concluída.');

  await page.goto(`${state.url}/calendario?view=agenda&data=${blockDay}`, {
    waitUntil: 'domcontentloaded',
  });
  const doneBlock = page.locator('button[aria-label*="Falar com o pedreiro"]').first();
  await expect(doneBlock).toBeVisible();
  const blockLabel = (await doneBlock.getAttribute('aria-label')) ?? '';
  if (
    !/^14:00[–-]15:00, .*Falar com o pedreiro.*evento do calendário Pessoal.*projeto .*concluída$/u.test(
      blockLabel,
    )
  ) {
    throw new Error(`O bloco concluído não tem o nome esperado: "${blockLabel}".`);
  }
  const artifacts = await capture(page, flowDir, '45-bloco-concluido');
  await doneBlock.click();
  const eventDialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(eventDialog).toBeVisible();
  await expect(eventDialog.getByLabel('Título', { exact: true })).toHaveValue(blockTask.title);
  artifacts.push(...(await capture(page, flowDir, '46-bloco-no-dialogo')));
  return {
    artifacts,
    summary: { blockDay, taskId: blockTask.id, projectId: project.id, blockLabel },
  };
}
