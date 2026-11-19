/**
 * Projetos — parte 1: cúpulas e status, criação do projeto com todos os campos e a nota
 * ligada, quadro (arrastar, desfazer, "Mover para…"), lista com filtros em 1280 e 360,
 * arquivo e reabrir. A parte 2 (`projetos-detalhe`) continua no mesmo cofre.
 *
 * A prova de tela é a principal; a API confirma cada mutação numa segunda leitura. O que é
 * pré-requisito (as notas pessoais) entra pela API para a falha acontecer no que a prova quer
 * provar, e não em dez cliques de preparação.
 */
import { expect } from '@playwright/test';
import { localDayInput } from '../lib.mjs';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';

export const name = 'projetos';
export const description = 'percorre cúpulas, status, projeto com nota, quadro, lista e arquivo';

function dayText(day) {
  return `${day.slice(8, 10)}/${day.slice(5, 7)}/${day.slice(0, 4)}`;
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

/** Cria uma nota pessoal pela API (a tela de Anotações tem fluxo próprio). */
async function createNote(page, title, text) {
  const created = await apiExpect(page, 'POST', '/api/v1/pages', 201, {
    title,
    icon: '📝',
    doc: docOf(text),
  });
  return pageIdFrom(created.body);
}

/** A nota pessoal da prova, criada só se ainda não existir (a retomada reusa a mesma). */
async function ensureNote(page, title, text) {
  const body = await apiExpect(
    page,
    'GET',
    `/api/v1/pages/link-targets?q=${encodeURIComponent(title)}`,
    200,
  );
  const found = (body.body.items ?? []).find((item) => item.title === title);
  if (found !== undefined && typeof found.id === 'string') return found.id;
  return createNote(page, title, text);
}

async function listProjects(page, cupolaId) {
  const list = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=list`,
    200,
  );
  return Array.isArray(list.body.items) ? list.body.items : [];
}

async function findProject(page, cupolaId, name) {
  const items = await listProjects(page, cupolaId);
  let found = items.find((item) => item.name === name);
  if (found === undefined) {
    const archive = await apiExpect(
      page,
      'GET',
      `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=archive`,
      200,
    );
    found = (archive.body.items ?? []).find((item) => item.name === name);
  }
  if (found === undefined) throw new Error(`O projeto "${name}" não apareceu na lista.`);
  return found;
}

function column(page, name) {
  return page.getByRole('region', { name, exact: true });
}

/** Arrasto com pausa entre os passos: o React precisa ver o `dragstart` antes do `dragover`. */
async function dragOnto(page, source, target) {
  await target.evaluate((element) => {
    element.scrollIntoView({ inline: 'center', block: 'nearest' });
  });
  await page.waitForTimeout(300);
  const from = await source.boundingBox();
  const to = await target.boundingBox();
  if (from === null || to === null)
    throw new Error('A origem ou o destino do arrasto não foi desenhado.');
  if (from.x < 0 || from.x + from.width > 1280 || to.x + to.width > 1280) {
    throw new Error(
      `O arrasto sairia da janela: origem ${JSON.stringify(from)}, destino ${JSON.stringify(to)}.`,
    );
  }
  const startX = from.x + from.width / 2;
  const startY = from.y + from.height / 2;
  await page.mouse.move(startX, startY);
  await page.mouse.down();
  await page.waitForTimeout(200);
  await page.mouse.move(startX + 10, startY + 10, { steps: 8 });
  await page.waitForTimeout(200);
  await page.mouse.move(to.x + to.width / 2, to.y + to.height / 2, { steps: 25 });
  await page.waitForTimeout(300);
  await page.mouse.up();
}

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const today = localDayInput();
  const startDay = today;
  const dueDay = addDays(today, 14);
  const milestoneDay = addDays(today, 7);
  const cupolaName = `Casa QA ${suffix}`;
  const projectName = `Reforma da cozinha ${suffix}`;
  let noteTitle = `Notas da reforma ${suffix}`;
  const personalNoteTitle = `Nota pessoal ${suffix}`;
  const artifacts = [];

  await ensureVault(page, state);
  artifacts.push(...(await capture(page, flowDir, '01-inicio')));

  // 1. Cúpula pessoal e os seis status que nascem com ela.
  await page.goto(`${state.url}/projetos/cupulas`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Cúpulas' })).toBeVisible();
  const personalCard = page.getByRole('article', { name: 'Pessoal' });
  await expect(personalCard).toBeVisible();
  await expect(personalCard).toContainText('Dono');
  artifacts.push(...(await capture(page, flowDir, '02-cupulas-com-a-pessoal')));

  await page.goto(`${state.url}/projetos`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: 'Projetos' })).toBeVisible();
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  const personalStatuses = page.getByRole('dialog', { name: 'Status da cúpula' });
  await expect(personalStatuses).toBeVisible();
  for (const [statusName, kind] of [
    ['Ideia', 'não iniciado'],
    ['Planejado', 'não iniciado'],
    ['Em andamento', 'ativo'],
    ['Pausado', 'pausado'],
    ['Concluído', 'concluído'],
    ['Cancelado', 'cancelado'],
  ]) {
    await expect(
      personalStatuses.getByText(new RegExp(`^${statusName} — ${kind}$`, 'u')),
    ).toBeVisible();
  }
  artifacts.push(...(await capture(page, flowDir, '03-seis-status-pessoais')));
  await personalStatuses.getByRole('button', { name: 'Cancelar' }).first().click();
  await expect(personalStatuses).toBeHidden();

  // 2. Criar a cúpula "Casa" (numa execução nova; numa retomada, ela já existe).
  const cupolasBefore = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  let cupola = (cupolasBefore.body.items ?? []).find((item) => item.name === cupolaName);
  if (cupola === undefined) {
    await page.goto(`${state.url}/projetos/cupulas`, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Nova cúpula' }).click();
    const cupolaDialog = page.getByRole('dialog', { name: 'Nova cúpula' });
    await expect(cupolaDialog).toBeVisible();
    await cupolaDialog.getByLabel('Nome', { exact: true }).fill(cupolaName);
    await cupolaDialog.getByRole('button', { name: 'Criar cúpula' }).click();
    await expect(page.getByText('Cúpula criada').first()).toBeVisible();
    await expect(cupolaDialog).toBeHidden();
    cupola = (await apiExpect(page, 'GET', '/api/v1/cupolas', 200)).body.items.find(
      (item) => item.name === cupolaName,
    );
    if (cupola === undefined) throw new Error('A cúpula criada não apareceu na API.');
    const cupolaCard = page.getByRole('article', { name: cupolaName });
    await expect(cupolaCard).toBeVisible();
    await expect(cupolaCard).toContainText('1 membro');
    await expect(cupolaCard).toContainText(/0 projetos?/u);
    artifacts.push(...(await capture(page, flowDir, '04-cupola-criada')));
  } else {
    await page.goto(`${state.url}/projetos/cupulas`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('article', { name: cupolaName })).toBeVisible();
  }
  const cupolaId = cupola.id;
  artifacts.push(saveApi(flowDir, '04-api-cupolas', 'GET /api/v1/cupolas', cupolasBefore));

  // 3. Status: renomear "Em andamento", recolorir, criar, reordenar e apagar sem projeto.
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByRole('button', { name: 'Status', exact: true }).click();
  const statuses = page.getByRole('dialog', { name: 'Status da cúpula' });
  await expect(statuses).toBeVisible();
  const initialStatuses = await apiExpect(
    page,
    'GET',
    `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
    200,
  );
  const activeStatus = (initialStatuses.body.items ?? []).find((item) => item.kind === 'active');
  if (activeStatus === undefined) throw new Error('A cúpula não tem status ativo.');
  if (activeStatus.name === 'Em andamento') {
    await statuses.getByRole('button', { name: 'Renomear Em andamento' }).click();
    await statuses.getByLabel('Nome do status Em andamento').fill('Mãos à obra');
    await statuses.getByRole('button', { name: 'Salvar nome' }).click();
    await expect(page.getByText('Status renomeado').first()).toBeVisible();
    await expect(statuses.getByText(/^Mãos à obra — ativo$/u)).toBeVisible();
  }
  if (activeStatus.palette !== 'teal') {
    const colorSelect = statuses
      .locator('label')
      .filter({ hasText: 'Cor de Mãos à obra' })
      .getByRole('combobox');
    await colorSelect.selectOption('teal');
    await expect(page.getByText('Cor do status atualizada').first()).toBeVisible();
  }
  artifacts.push(...(await capture(page, flowDir, '05-status-renomeado-e-recolorido')));

  const reviewBefore = (initialStatuses.body.items ?? []).find(
    (item) => item.name === 'Em revisão',
  );
  if (reviewBefore === undefined) {
    await statuses.getByLabel('Nome do novo status').fill('Em revisão');
    await statuses.getByLabel('Tipo do novo status').selectOption('active');
    await statuses.getByLabel('Cor do novo status').selectOption('magenta');
    await statuses.getByRole('button', { name: 'Criar status' }).click();
    await expect(page.getByText('Status criado').first()).toBeVisible();
    await statuses.getByRole('button', { name: 'Subir Em revisão' }).click();
    await expect(page.getByText('Ordem dos status atualizada').first()).toBeVisible();
  }
  artifacts.push(...(await capture(page, flowDir, '06-status-criado-e-reordenado')));

  const statusBeforeDelete = await apiExpect(
    page,
    'GET',
    `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
    200,
  );
  const reviewStatus = (statusBeforeDelete.body.items ?? []).find(
    (item) => item.name === 'Em revisão',
  );
  if (reviewStatus === undefined) throw new Error('O status "Em revisão" não voltou na lista.');
  const order = statusBeforeDelete.body.items.map((item) => item.name);
  const moveIndex = order.indexOf('Em revisão');
  const previous = order[moveIndex - 1];
  if (previous === undefined) throw new Error('O status criado não subiu na ordem.');
  artifacts.push(
    saveApi(
      flowDir,
      '06-api-statuses',
      `GET /api/v1/projects/statuses?cupolaId=${cupolaId}`,
      statusBeforeDelete,
    ),
  );

  await statuses.getByRole('button', { name: 'Apagar Em revisão' }).focus();
  await page.keyboard.press('Enter');
  const removeStatus = page.getByRole('alertdialog', { name: 'Apagar status?' });
  await expect(removeStatus).toBeVisible();
  await expect(removeStatus.getByLabel('Mover os projetos para')).toBeVisible();
  await removeStatus.getByRole('button', { name: 'Apagar status' }).click();
  await expect(page.getByText('Status apagado').first()).toBeVisible();
  await expect(statuses.getByText(/^Em revisão — ativo$/u)).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '07-status-apagado')));
  await statuses.getByRole('button', { name: 'Cancelar' }).first().click();
  await expect(statuses).toBeHidden();

  // Pré-requisitos da nota: uma pessoal (para o vínculo) e outra para o limite do `[[ ]]`.
  let noteId = await ensureNote(page, noteTitle, 'O que já está decidido para a reforma.');
  await ensureNote(page, personalNoteTitle, 'Rascunho pessoal.');

  // 4. Criar o projeto com todos os campos, inclusive a nota ligada pelo seletor.
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  const existingProjects = await listProjects(page, cupolaId);
  const archivedProjects = await apiExpect(
    page,
    'GET',
    `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=archive`,
    200,
  );
  const createdNow = ![...existingProjects, ...(archivedProjects.body.items ?? [])].some(
    (item) => item.name === projectName,
  );
  if (!createdNow) {
    await expect(page.getByRole('button', { name: 'Novo projeto' })).toBeVisible();
  } else {
    await expect(page.getByText('Nenhum projeto ainda')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Novo projeto' })).toBeVisible();
    await page.locator('body').click({ position: { x: 2, y: 2 } });
    await page.keyboard.press('n');
    const projectDialog = page.getByRole('dialog', { name: 'Novo projeto' });
    await expect(projectDialog).toBeVisible();
    await projectDialog.getByLabel('Nome', { exact: true }).fill(projectName);
    await projectDialog
      .getByLabel('Descrição curta', { exact: true })
      .fill('Piso, bancada e armários da cozinha.');
    await projectDialog.getByLabel('Ícone ou emoji', { exact: true }).fill('🍳');
    await projectDialog.getByLabel('Cor', { exact: true }).selectOption('violet');
    await projectDialog.getByLabel('Status inicial', { exact: true }).selectOption({
      label: 'Mãos à obra',
    });
    await projectDialog.getByLabel('Início', { exact: true }).fill(startDay);
    await projectDialog.getByLabel('Prazo', { exact: true }).fill(dueDay);
    await projectDialog.getByLabel('Prioridade', { exact: true }).selectOption('high');
    await projectDialog.getByLabel('Minha área', { exact: true }).selectOption({ label: 'Saúde' });
    await projectDialog.getByRole('button', { name: 'Escolher nota' }).click();
    const picker = page.getByRole('dialog', { name: 'Ligar a uma nota' });
    await expect(picker).toBeVisible();
    await picker.getByLabel('Buscar nota').fill(noteTitle);
    await picker.getByRole('button', { name: noteTitle }).click();
    await expect(picker).toBeHidden();
    await expect(projectDialog.getByText(noteTitle, { exact: true })).toBeVisible();
    artifacts.push(...(await capture(page, flowDir, '08-formulario-do-projeto')));
    await projectDialog.getByRole('button', { name: 'Criar projeto' }).click();
    await expect(page.getByText('Projeto criado').first()).toBeVisible();
    await expect(projectDialog).toBeHidden();
  }

  const project = await findProject(page, cupolaId, projectName);
  const projectId = project.id;
  let detailResponse = await apiExpect(page, 'GET', `/api/v1/projects/${projectId}`, 200);
  if (detailResponse.body.status.kind !== 'active') {
    const activeNow = (
      await apiExpect(
        page,
        'GET',
        `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
        200,
      )
    ).body.items.find((item) => item.kind === 'active');
    if (activeNow === undefined) throw new Error('A cúpula ficou sem status ativo.');
    detailResponse = await apiExpect(page, 'PATCH', `/api/v1/projects/${projectId}`, 200, {
      baseRevision: detailResponse.body.revision,
      statusId: activeNow.id,
    });
  }
  if (detailResponse.body.pageId === null) {
    detailResponse = await apiExpect(page, 'PATCH', `/api/v1/projects/${projectId}`, 200, {
      baseRevision: detailResponse.body.revision,
      pageId: noteId,
    });
  }
  const detail = detailResponse.body;
  if (createdNow) {
    if (detail.pageId !== noteId) {
      throw new Error(`A nota ligada deveria ser ${noteId}; veio ${String(detail.pageId)}.`);
    }
  } else if (detail.pageId !== null) {
    noteId = detail.pageId;
    noteTitle = detail.note?.title ?? noteTitle;
  }
  artifacts.push(
    saveApi(flowDir, '08-api-project-detail', `GET /api/v1/projects/${projectId}`, detailResponse),
  );

  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  const createdColumn = column(page, 'Mãos à obra — ativo');
  await expect(createdColumn.getByRole('article', { name: projectName })).toBeVisible();
  const card = createdColumn.getByRole('article', { name: projectName });
  await expect(card).toContainText('Prioridade: Alta');
  await expect(card).toContainText(`Prazo: ${dayText(dueDay)}`);
  await expect(card).toContainText('0%');
  await expect(card).toContainText('Saúde');
  artifacts.push(...(await capture(page, flowDir, '09-projeto-no-quadro')));

  // 5. Quadro: arrastar e desfazer; "Mover para…" pelo teclado.
  const pausedColumn = column(page, 'Pausado — pausado');
  await dragOnto(page, card, pausedColumn);
  await expect(page.getByText('Projeto movido para Pausado.').first()).toBeVisible();
  await expect(pausedColumn.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '10-card-arrastado')));
  await page.getByRole('button', { name: 'Desfazer', exact: true }).click();
  await expect(page.getByText('Mudança desfeita').first()).toBeVisible();
  await expect(createdColumn.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '11-desfazer-do-arrasto')));

  await page.getByRole('button', { name: `Ações de ${projectName}`, exact: true }).focus();
  await page.keyboard.press('Enter');
  await page.getByRole('menuitem', { name: 'Mover para…' }).focus();
  await page.keyboard.press('Enter');
  const moveDialog = page.getByRole('dialog', { name: 'Mover para…' });
  await expect(moveDialog).toBeVisible();
  await moveDialog.getByRole('button', { name: 'Concluído', exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Projeto movido para Concluído').first()).toBeVisible();
  const doneColumn = column(page, 'Concluído — concluído');
  await expect(doneColumn.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '12-mover-pelo-teclado')));

  // Volta ao ativo pelo mesmo menu, agora com o ponteiro, para as próximas etapas.
  await page.getByRole('button', { name: `Ações de ${projectName}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mover para…' }).click();
  await expect(moveDialog).toBeVisible();
  await moveDialog.getByRole('button', { name: 'Mãos à obra', exact: true }).click();
  await expect(page.getByText('Projeto movido para Mãos à obra').first()).toBeVisible();
  await expect(createdColumn.getByRole('article', { name: projectName })).toBeVisible();

  // 6. Lista com filtros, em 1280 e em 360.
  await page.goto(`${state.url}/projetos/lista?cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('region', { name: 'Lista de projetos' })).toBeVisible();
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  const filters = page.getByRole('form', { name: 'Filtros de projetos' });
  await filters.getByLabel('Tipo de status').selectOption('active');
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  await filters.getByLabel('Área').selectOption({ label: 'Saúde' });
  await filters.getByLabel('Prazo').selectOption('month');
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '13-lista-filtrada-1280')));

  await filters.getByLabel('Tipo de status').selectOption('done');
  await expect(page.getByRole('article', { name: projectName })).toHaveCount(0);
  await expect(page.getByText('Nenhum projeto com esses filtros')).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '14-lista-sem-resultado')));
  await filters.getByRole('button', { name: 'Limpar filtros' }).click();
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto(`${state.url}/projetos?cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page).toHaveURL(/\/projetos\/lista\?/u);
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  const narrow = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
  }));
  if (narrow.scrollWidth > narrow.innerWidth) {
    throw new Error(
      `A lista em 360 px rola para o lado: ${String(narrow.scrollWidth)} > ${String(narrow.innerWidth)}.`,
    );
  }
  const narrowFilters = page.getByRole('form', { name: 'Filtros de projetos' });
  await narrowFilters.getByLabel('Área').selectOption({ label: 'Saúde' });
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '15-lista-360')));
  await page.setViewportSize({ width: 1280, height: 800 });

  // 7. Arquivo e reabrir: manda o projeto para o cancelado e volta pelo arquivo.
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByRole('button', { name: `Ações de ${projectName}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Mover para…' }).click();
  await moveDialog.getByRole('button', { name: 'Cancelado', exact: true }).click();
  await expect(page.getByText('Projeto movido para Cancelado').first()).toBeVisible();
  await expect(page.getByRole('article', { name: projectName })).toHaveCount(0);

  await page.goto(`${state.url}/projetos/arquivo?cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('region', { name: 'Arquivo de projetos' })).toBeVisible();
  const archiveRegion = page.getByRole('region', { name: 'Arquivo de projetos' });
  await expect(archiveRegion.getByText(projectName, { exact: true })).toBeVisible({
    timeout: 15_000,
  });
  artifacts.push(...(await capture(page, flowDir, '16-arquivo')));
  await page.getByRole('button', { name: `Reabrir ${projectName}` }).click();
  const reopenDialog = page.getByRole('dialog', { name: 'Reabrir projeto' });
  await expect(reopenDialog).toBeVisible();
  await reopenDialog.getByRole('button', { name: 'Pausado', exact: true }).click();
  await expect(page.getByText('Projeto reaberto').first()).toBeVisible();
  await expect(archiveRegion.getByText(projectName, { exact: true })).toHaveCount(0);
  artifacts.push(...(await capture(page, flowDir, '17-projeto-reaberto')));

  // Volta ao ativo pelo seletor do detalhe (o cartão da Início lê só os ativos).
  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.getByLabel('Mover para…').selectOption({ label: 'Mãos à obra' });
  await expect(page.getByText('Status alterado para Mãos à obra').first()).toBeAttached();
  return {
    artifacts,
    summary: {
      cupolaId,
      projectId,
      noteId,
      dueDay,
      milestoneDay,
      today,
    },
  };
}
