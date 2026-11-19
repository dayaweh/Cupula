/**
 * Projetos — parte 2: detalhe, tarefas por marco, nota, calendário, metas, sino, Início,
 * Ctrl+K, apagar e desfazer, tema escuro e acessibilidade.
 *
 * Continua a jornada de `projetos.mjs` no mesmo cofre e no mesmo run: os nomes carregam o
 * sufixo do run, então a parte 2 acha a cúpula e o projeto pela API em vez de receber estado
 * entre processos. Os pré-requisitos que não são o alvo da prova entram pela API.
 */
import { expect } from '@playwright/test';
import { instantOf, localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';

export const name = 'projetos-detalhe';
export const description =
  'detalhe, tarefas por marco, nota, calendário com bloco, meta, sino, Início, Ctrl+K e desfazer';

const MILESTONE = 'Demolição';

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

function weekdayOf(day) {
  const parts = day.split('-');
  return new Date(
    Date.UTC(Number(parts[0] ?? '0'), Number(parts[1] ?? '1') - 1, Number(parts[2] ?? '1')),
  ).getUTCDay();
}

function nextWednesday(day) {
  return addDays(day, (3 - weekdayOf(day) + 7) % 7);
}

function pageIdFrom(body) {
  const id = body.id;
  if (typeof id !== 'string' || id.length === 0) {
    throw new Error(`Resposta sem id: ${JSON.stringify(body)}`);
  }
  return id;
}

function docOf(...paragraphs) {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: paragraphs.map((text) => ({
      type: 'paragraph',
      attrs: { blockId: crypto.randomUUID() },
      content: [{ type: 'text', text }],
    })),
  };
}

async function createNote(page, title, text) {
  const created = await apiExpect(page, 'POST', '/api/v1/pages', 201, {
    title,
    icon: '📝',
    doc: docOf(text),
  });
  return pageIdFrom(created.body);
}

async function createTask(page, projectId, title, extra = {}) {
  const created = await apiExpect(page, 'POST', '/api/v1/tasks', 201, {
    title,
    projectId,
    ...extra,
  });
  return created.body;
}

async function dragTaskToGrid(page, taskId, day) {
  const source = page.locator(`[data-task-drag="${taskId}"]`);
  await expect(source).toBeVisible();
  await source.scrollIntoViewIfNeeded();
  const lane = page.locator('td.fc-timegrid-slot-lane[data-time="14:00:00"]').first();
  await lane.scrollIntoViewIfNeeded();
  const header = page.locator(`.fc-col-header-cell[data-date="${day}"]`);
  await expect(header).toBeVisible();
  const from = await source.boundingBox();
  const laneBox = await lane.boundingBox();
  const headerBox = await header.boundingBox();
  if (from === null || laneBox === null || headerBox === null) {
    throw new Error('A tarefa ou o horário não foi desenhado.');
  }
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.mouse.move(startX + 12, startY + 12, { steps: 6 });
  await page.mouse.move(headerBox.x + headerBox.width / 2, laneBox.y + laneBox.height / 2, {
    steps: 20,
  });
  await page.mouse.up();
}

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const today = localDayInput();
  const dueDay = addDays(today, 14);
  const milestoneDay = addDays(today, 7);
  const blockDay = nextWednesday(today);
  const cupolaName = `Casa QA ${suffix}`;
  const projectName = `Reforma da cozinha ${suffix}`;
  const manualName = `Projeto manual ${suffix}`;
  const otherNoteTitle = `Notas do manual ${suffix}`;
  const personalNoteTitle = `Nota pessoal ${suffix}`;
  const artifacts = [];

  await ensureVault(page, state);

  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === cupolaName);
  if (cupola === undefined) {
    throw new Error(`A cúpula "${cupolaName}" não existe; rode projetos antes.`);
  }
  const cupolaId = cupola.id;
  const list = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=list`,
    200,
  );
  const exists = (list.body.items ?? []).some((item) => item.name === projectName);
  if (!exists) {
    const archive = await apiExpect(
      page,
      'GET',
      `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=archive`,
      200,
    );
    const archived = (archive.body.items ?? []).find((item) => item.name === projectName);
    if (archived !== undefined) {
      const statuses = await apiExpect(
        page,
        'GET',
        `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
        200,
      );
      const active = (statuses.body.items ?? []).find((item) => item.kind === 'active');
      if (active === undefined) throw new Error('A cúpula ficou sem status ativo.');
      const revived = await apiExpect(page, 'PATCH', `/api/v1/projects/${archived.id}`, 200, {
        baseRevision: archived.revision,
        statusId: active.id,
      });
      if (revived.body.name !== projectName) {
        throw new Error(`O projeto "${projectName}" não voltou ao ativo.`);
      }
      list.body.items = [revived.body];
    }
  }
  const current = (list.body.items ?? []).find((item) => item.name === projectName);
  if (current === undefined) {
    throw new Error(`O projeto "${projectName}" não existe; rode projetos antes.`);
  }
  const projectId = current.id;
  const detailResponse = await apiExpect(page, 'GET', `/api/v1/projects/${projectId}`, 200);
  const noteTitle = detailResponse.body.note?.title ?? `Notas da reforma ${suffix}`;
  const noteId = detailResponse.body.pageId;

  // 8. Detalhe: marcos, tarefas por marco, progresso e manual.
  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '18-detalhe-cabecalho')));

  await page.getByRole('tab', { name: 'Marcos' }).click();
  const milestones = page.getByRole('region', { name: `Marcos de ${projectName}` });
  await expect(milestones).toBeVisible();
  await milestones.getByLabel('Nome do marco').fill(MILESTONE);
  await milestones.getByLabel('Data').fill(milestoneDay);
  await milestones.getByRole('button', { name: 'Criar marco' }).click();
  await expect(page.getByText('Marco criado').first()).toBeVisible();
  await expect(milestones.getByText(MILESTONE, { exact: true })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '19-marco-criado')));

  await page.getByRole('tab', { name: 'Tarefas' }).click();
  const tasksRegion = page.getByRole('region', { name: `Tarefas de ${projectName}` });
  await expect(tasksRegion).toBeVisible();
  for (const [title, milestone] of [
    ['Comprar piso', MILESTONE],
    ['Escolher a bancada', MILESTONE],
    ['Lavar a louça', null],
  ]) {
    await page.getByRole('button', { name: 'Nova tarefa' }).click();
    const taskDialog = page.getByRole('dialog', { name: 'Nova tarefa' });
    await expect(taskDialog).toBeVisible();
    await taskDialog.getByLabel('Título', { exact: true }).fill(title);
    await taskDialog.getByLabel('Prazo', { exact: true }).fill(addDays(today, 2));
    if (milestone !== null) {
      await taskDialog.getByLabel('Marco', { exact: true }).selectOption({ label: milestone });
    }
    await taskDialog.getByRole('button', { name: 'Criar tarefa' }).click();
    await expect(page.getByText('Tarefa criada').first()).toBeVisible();
    await expect(taskDialog).toBeHidden();
  }
  await expect(tasksRegion.getByRole('region', { name: MILESTONE, exact: true })).toBeVisible();
  await expect(tasksRegion.getByRole('region', { name: 'Sem marco', exact: true })).toBeVisible();

  await tasksRegion.getByRole('checkbox', { name: 'Concluir Comprar piso' }).click();
  await expect(page.getByText('1 de 3 tarefas concluídas')).toBeVisible();
  await expect(page.getByText('33%', { exact: true }).first()).toBeVisible();
  await expect(page.getByText('Comprar piso', { exact: true }).first()).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '20-tarefa-concluida')));

  await page.getByRole('button', { name: 'Ações de Lavar a louça', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mover para marco…' }).click();
  const moveTaskDialog = page.getByRole('dialog', { name: 'Mover para marco' });
  await expect(moveTaskDialog).toBeVisible();
  await moveTaskDialog.getByRole('button', { name: `Mover para ${MILESTONE}` }).click();
  await expect(
    tasksRegion
      .getByRole('region', { name: MILESTONE, exact: true })
      .getByText('Lavar a louça', { exact: true }),
  ).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '21-tarefa-movida-de-marco')));

  artifacts.push(
    saveApi(
      flowDir,
      '21-api-project-tasks',
      `GET /api/v1/projects/${projectId}/tasks`,
      await apiExpect(page, 'GET', `/api/v1/projects/${projectId}/tasks`, 200),
    ),
  );
  // Reordenar pelo menu (o caminho de teclado) e depois arrastar para o fim do grupo.
  await page.getByRole('button', { name: 'Ações de Lavar a louça', exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mover Lavar a louça para cima' }).click();
  await expect(page.getByText('Tarefa reordenada.').first()).toBeVisible();
  const dropEnd = page.locator(`li[aria-label="Soltar no fim de ${MILESTONE}"]`);
  const piso = tasksRegion.getByRole('article', { name: 'Comprar piso' });
  await piso.dragTo(dropEnd);
  await expect(page.getByText('Tarefa reordenada.').first()).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '22-tarefas-reordenadas')));

  await page.getByRole('tab', { name: 'Agenda' }).click();
  const agendaRegion = page.getByRole('region', { name: `Agenda de ${projectName}` });
  await expect(agendaRegion).toBeVisible();
  await expect(agendaRegion.getByRole('region', { name: 'Próximos prazos' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '23-agenda-do-projeto')));

  // Projeto sem tarefas contáveis: o progresso manual. Ele nasce num status criado agora, que
  // será apagado com `moveTo` para "Pausado" logo depois.
  const reviewStatus = await apiExpect(page, 'POST', '/api/v1/projects/statuses', 201, {
    cupolaId,
    name: 'Para revisar',
    kind: 'active',
    palette: 'orange',
  });
  const manual = await apiExpect(page, 'POST', '/api/v1/projects', 201, {
    cupolaId,
    name: manualName,
    palette: 'teal',
    statusId: reviewStatus.body.id,
  });
  const manualId = pageIdFrom(manual.body);
  const manualNoteId = await createNote(page, otherNoteTitle, 'Notas do segundo projeto.');
  await apiExpect(page, 'PATCH', `/api/v1/projects/${manualId}`, 200, {
    baseRevision: manual.body.revision,
    pageId: manualNoteId,
  });
  await page.goto(`${state.url}/projetos/${manualId}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByText('Sem tarefa contável ainda')).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Progresso manual' })).toBeVisible();
  const manualForm = page.locator('section[aria-labelledby="projeto-progresso-manual"]');
  await manualForm.getByLabel('Progresso em porcentagem').fill('40');
  await manualForm.getByRole('button', { name: 'Salvar progresso' }).click();
  await expect(page.getByText('Progresso salvo').first()).toBeVisible();
  await expect(page.getByText('40%', { exact: true }).first()).toBeVisible();
  const manualDetail = await apiExpect(page, 'GET', `/api/v1/projects/${manualId}`, 200);
  if (manualDetail.body.progress.percent !== 40 || manualDetail.body.progress.mode !== 'manual') {
    throw new Error(
      `O progresso manual deveria ser 40/manual: ${JSON.stringify(manualDetail.body.progress)}`,
    );
  }
  artifacts.push(...(await capture(page, flowDir, '24-progresso-manual')));
  artifacts.push(
    saveApi(flowDir, '24-api-manual', `GET /api/v1/projects/${manualId}`, manualDetail),
  );

  // 3b. Apagar um status que tem projeto, escolhendo o destino (`moveTo`).
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  const finalStatuses = page.getByRole('dialog', { name: 'Status da cúpula' });
  await expect(finalStatuses).toBeVisible();
  await finalStatuses.getByRole('button', { name: 'Apagar Para revisar' }).focus();
  await page.keyboard.press('Enter');
  const moveStatusDialog = page.getByRole('alertdialog', { name: 'Apagar status?' });
  await expect(moveStatusDialog).toBeVisible();
  await expect(moveStatusDialog).toContainText(
    'Os projetos de "Para revisar" vão para o status escolhido.',
  );
  await moveStatusDialog.getByLabel('Mover os projetos para').selectOption({ label: 'Pausado' });
  artifacts.push(...(await capture(page, flowDir, '24b-apagar-status-com-mover')));
  await moveStatusDialog.getByRole('button', { name: 'Apagar status' }).click();
  await expect(page.getByText('Status apagado').first()).toBeVisible();
  await expect(finalStatuses.getByText(/^Para revisar — ativo$/u)).toHaveCount(0);
  const manualMoved = await apiExpect(page, 'GET', `/api/v1/projects/${manualId}`, 200);
  if (manualMoved.body.status.name !== 'Pausado') {
    throw new Error(
      `O projeto do status apagado deveria ter ido para Pausado: ${manualMoved.body.status.name}`,
    );
  }
  artifacts.push(
    saveApi(flowDir, '24b-api-manual-moved', `GET /api/v1/projects/${manualId}`, manualMoved),
  );
  await finalStatuses.getByRole('button', { name: 'Cancelar' }).first().click();
  await expect(finalStatuses).toBeHidden();

  // 9. Nota: abrir pelo projeto, selo e `[[ ]]` só da cúpula.
  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Nota' }).click();
  const notePanel = page.getByRole('region', { name: 'Nota do projeto' });
  await expect(notePanel.getByText(noteTitle, { exact: true })).toBeVisible();
  await notePanel.getByRole('link', { name: 'Abrir nota' }).click();
  await expect(page).toHaveURL(new RegExp(`/anotacoes/${noteId}$`, 'u'));
  await expect(page.getByText(`Nota do projeto · ${projectName}`, { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Nota de projeto' })).toContainText(
    'Seu papel: Dono',
  );
  artifacts.push(...(await capture(page, flowDir, '25-nota-do-projeto')));

  const editor = page.getByRole('textbox', { name: noteTitle });
  await editor.click();
  await page.keyboard.press('End');
  await page.keyboard.type(' [[Nota');
  const wikilinkMenu = page.getByRole('listbox');
  await expect(wikilinkMenu).toBeVisible();
  await expect(wikilinkMenu.getByRole('option').filter({ hasText: otherNoteTitle })).toBeVisible();
  await expect(wikilinkMenu.getByRole('option').filter({ hasText: personalNoteTitle })).toHaveCount(
    0,
  );
  artifacts.push(...(await capture(page, flowDir, '26-wikilink-so-da-cupola')));
  await page.keyboard.press('Escape');
  const linkTargets = await apiExpect(
    page,
    'GET',
    `/api/v1/pages/link-targets?q=Nota&cupolaId=${encodeURIComponent(cupolaId)}`,
    200,
  );
  const linkTitles = (linkTargets.body.items ?? []).map((item) => item.title);
  if (linkTitles.includes(personalNoteTitle)) {
    throw new Error('O autocomplete da nota de cúpula devolveu uma nota pessoal.');
  }
  artifacts.push(
    saveApi(
      flowDir,
      '26-api-link-targets',
      `GET /api/v1/pages/link-targets?cupolaId=${cupolaId}`,
      linkTargets,
    ),
  );

  // 10. Calendário: fonte Projetos, prazo, marco, tarefa e bloco.
  const calendarTask = await createTask(page, projectId, 'Escolher a bancada para o calendário', {
    dueDate: addDays(today, 3),
  });
  const blockTask = await createTask(page, projectId, 'Falar com o pedreiro', {});
  await page.goto(`${state.url}/calendario?view=agenda&data=${dueDay}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('heading', { level: 1, name: 'Calendário' })).toBeVisible();
  const deadline = page.getByRole('button', {
    name: new RegExp(`^dia inteiro, ${projectName}, projeto$`, 'u'),
  });
  await expect(deadline).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '27-calendario-prazo')));
  await deadline.click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${projectId}$`, 'u'));

  await page.goto(`${state.url}/calendario?view=agenda&data=${milestoneDay}`, {
    waitUntil: 'domcontentloaded',
  });
  const milestoneMarker = page.getByRole('button', {
    name: new RegExp(`^dia inteiro, ${projectName} · ${MILESTONE}, projeto$`, 'u'),
  });
  await expect(milestoneMarker).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '28-calendario-marco')));

  const taskDay = addDays(today, 3);
  await page.goto(`${state.url}/calendario?view=agenda&data=${taskDay}`, {
    waitUntil: 'domcontentloaded',
  });
  const taskItem = page.getByRole('button', {
    name: new RegExp(`^dia inteiro, ${calendarTask.title}, tarefa, projeto ${projectName}$`, 'u'),
  });
  await expect(taskItem).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '29-calendario-tarefa-com-projeto')));

  const sidebar = page.locator('aside');
  const projectsSource = sidebar.getByRole('checkbox', { name: /^Projetos/u });
  await expect(projectsSource).toBeChecked();
  await projectsSource.click();
  await expect(projectsSource).not.toBeChecked();
  await page.goto(`${state.url}/calendario?view=agenda&data=${dueDay}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.getByRole('button', {
      name: new RegExp(`^dia inteiro, ${projectName}, projeto$`, 'u'),
    }),
  ).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '30-fonte-projetos-desligada')));
  await sidebar.getByRole('checkbox', { name: /^Projetos/u }).click();

  await page.goto(`${state.url}/calendario?view=week&data=${blockDay}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(
    page.getByRole('heading', { name: 'Tarefas para agendar', exact: true }),
  ).toBeVisible();
  await dragTaskToGrid(page, blockTask.id, blockDay);
  const blockDialog = page.getByRole('dialog', { name: 'Agendar bloco' });
  await expect(blockDialog).toBeVisible();
  await blockDialog.getByLabel('Início').fill('14:00');
  await blockDialog.getByLabel('Duração (minutos)').fill('60');
  artifacts.push(...(await capture(page, flowDir, '31-dialogo-do-bloco')));
  await blockDialog.getByRole('button', { name: 'Salvar' }).click();
  await expect(page.getByText('Bloco criado').first()).toBeVisible();

  const from = instantOf(blockDay, '00:00');
  const agenda = await apiExpect(
    page,
    'GET',
    `/api/v1/projects/${projectId}/agenda?from=${from}&to=${from + 2 * 24 * 60 * 60_000}`,
    200,
  );
  const blockItem = (agenda.body.items ?? []).find(
    (item) => item.kind === 'event' && item.meta?.taskId === blockTask.id,
  );
  if (blockItem === undefined) throw new Error('O bloco criado não apareceu na agenda do projeto.');
  if (
    blockItem.start !== instantOf(blockDay, '14:00') ||
    blockItem.end !== instantOf(blockDay, '15:00')
  ) {
    throw new Error(`O bloco deveria ser 14h–15h: ${JSON.stringify(blockItem)}`);
  }
  artifacts.push(
    saveApi(flowDir, '31-api-project-agenda', `GET /api/v1/projects/${projectId}/agenda`, agenda),
  );

  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Tarefas' }).click();
  await page.getByRole('checkbox', { name: `Concluir ${blockTask.title}` }).click();
  await expect(page.getByRole('checkbox', { name: `Reabrir ${blockTask.title}` })).toBeChecked();
  await page.goto(`${state.url}/calendario?view=agenda&data=${blockDay}`, {
    waitUntil: 'domcontentloaded',
  });
  const doneBlock = page.getByRole('button', {
    name: new RegExp(
      `^14:00[–-]15:00, ${blockTask.title}, evento do calendário Pessoal, projeto ${projectName}, concluída$`,
      'u',
    ),
  });
  await expect(doneBlock).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '32-bloco-concluido')));
  await doneBlock.click();
  const eventDialog = page.getByRole('dialog', { name: 'Editar evento' });
  await expect(eventDialog).toBeVisible();
  await expect(eventDialog.getByLabel('Título', { exact: true })).toHaveValue(blockTask.title);
  artifacts.push(...(await capture(page, flowDir, '33-bloco-no-dialogo')));
  await page.keyboard.press('Escape');

  return { artifacts, summary: { projectId, noteId, blockDay, manualId } };
}
