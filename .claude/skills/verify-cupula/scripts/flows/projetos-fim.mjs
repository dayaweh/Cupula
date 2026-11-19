/**
 * Projetos — parte 3: visão Tarefas e redirecionamento, meta de fonte Projeto, sino, cartão da
 * Início, Ctrl+K, apagar o projeto e desfazer, tema escuro, rótulos/foco e membros em leitura.
 *
 * Continua a jornada no mesmo cofre e no mesmo run. Os nomes carregam o sufixo do run, então a
 * parte 3 acha a cúpula, o projeto e o projeto manual pela API.
 */
import { expect } from '@playwright/test';
import { apiExpect, capture, ensureVault, saveApi } from './common.mjs';

export const name = 'projetos-fim';
export const description =
  'visão Tarefas, meta de projeto, sino, cartão da Início, Ctrl+K, desfazer, tema e foco';

async function findProject(page, cupolaId, name) {
  for (const view of ['list', 'archive']) {
    const body = await apiExpect(
      page,
      'GET',
      `/api/v1/projects?cupolaId=${encodeURIComponent(cupolaId)}&view=${view}`,
      200,
    );
    const found = (body.body.items ?? []).find((item) => item.name === name);
    if (found !== undefined) return found;
  }
  throw new Error(`O projeto "${name}" não existe; rode as partes anteriores antes.`);
}

export async function run({ page, state, runId, flowDir }) {
  const suffix = runId.slice(-6);
  const cupolaName = `Casa QA ${suffix}`;
  const projectName = `Reforma da cozinha ${suffix}`;
  const manualName = `Projeto manual ${suffix}`;
  const avulsaTitle = `Tarefa avulsa da mudança ${runId.slice(-6)} ${Date.now().toString(36).slice(-3)}`;
  const goalTitle = `Concluir 10 tarefas da reforma ${suffix}`;
  const artifacts = [];

  await ensureVault(page, state);
  await apiExpect(page, 'PATCH', '/api/v1/settings', 200, { theme: 'light' });
  await page.reload({ waitUntil: 'domcontentloaded' });

  const cupolas = await apiExpect(page, 'GET', '/api/v1/cupolas', 200);
  const cupola = (cupolas.body.items ?? []).find((item) => item.name === cupolaName);
  if (cupola === undefined) throw new Error(`A cúpula "${cupolaName}" não existe.`);
  const cupolaId = cupola.id;
  const project = await findProject(page, cupolaId, projectName);
  const projectId = project.id;
  const manual = await findProject(page, cupolaId, manualName);
  const manualId = manual.id;
  const detail = await apiExpect(page, 'GET', `/api/v1/projects/${projectId}`, 200);
  if (detail.body.status.kind !== 'active') {
    const statuses = await apiExpect(
      page,
      'GET',
      `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
      200,
    );
    const active = (statuses.body.items ?? []).find((item) => item.kind === 'active');
    if (active === undefined) throw new Error('A cúpula ficou sem status ativo.');
    await apiExpect(page, 'PATCH', `/api/v1/projects/${projectId}`, 200, {
      baseRevision: detail.body.revision,
      statusId: active.id,
    });
  }

  // 11. Visão Tarefas e o redirecionamento de /calendario/tarefas.
  const avulsa = await apiExpect(page, 'POST', '/api/v1/tasks', 201, { title: avulsaTitle });
  await page.goto(`${state.url}/calendario/tarefas?tarefa=${avulsa.body.id}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page).toHaveURL(new RegExp(`/projetos/tarefas\\?tarefa=${avulsa.body.id}$`, 'u'));
  await expect(page.getByRole('heading', { level: 1, name: 'Tarefas' })).toBeVisible();
  await expect(page.getByRole('region', { name: 'Tarefas por projeto' })).toBeVisible();
  const avulsas = page.getByRole('region', { name: 'Avulsas', exact: true });
  await expect(avulsas).toBeVisible();
  await expect(avulsas.getByText(avulsaTitle, { exact: true })).toBeVisible();
  await expect(page.getByRole('region', { name: projectName, exact: true })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '34-visao-tarefas-avulsas')));

  // 12. Meta de fonte Projeto (criada pela tela na primeira passada; retomadas reusam).
  const goalsBefore = await apiExpect(page, 'GET', '/api/v1/goals?archived=true', 200);
  let goal = (goalsBefore.body.items ?? []).find((item) => item.title === goalTitle);
  if (goal === undefined) {
    await page.goto(`${state.url}/metas/metas`, { waitUntil: 'domcontentloaded' });
    await expect(page.getByRole('heading', { level: 1, name: 'Metas e Hábitos' })).toBeVisible();
    await page.getByRole('button', { name: 'Nova meta' }).click();
    const goalDialog = page.getByRole('dialog', { name: 'Nova meta' });
    await expect(goalDialog).toBeVisible();
    await goalDialog.getByLabel('Título', { exact: true }).fill(goalTitle);
    await goalDialog.getByLabel('Fonte do progresso', { exact: true }).selectOption('project');
    await goalDialog.getByLabel('Projeto', { exact: true }).selectOption({ label: projectName });
    await goalDialog.getByLabel('Valor inicial', { exact: true }).fill('0');
    await goalDialog.getByLabel('Valor alvo', { exact: true }).fill('10');
    await goalDialog.getByRole('button', { name: 'Salvar' }).click();
    await expect(page.getByText('Meta criada').first()).toBeVisible();
    const created = await apiExpect(page, 'GET', '/api/v1/goals?archived=true', 200);
    goal = (created.body.items ?? []).find((item) => item.title === goalTitle);
    if (goal === undefined) throw new Error('A meta de projeto não apareceu na API.');
    artifacts.push(...(await capture(page, flowDir, '35-meta-criada')));
  }

  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Tarefas' }).click();
  const reopenPiso = page.getByRole('checkbox', { name: 'Reabrir Comprar piso' });
  if ((await reopenPiso.count()) > 0) {
    await reopenPiso.click();
    await expect(page.getByRole('checkbox', { name: 'Concluir Comprar piso' })).not.toBeChecked();
  }
  const progressBefore = await apiExpect(page, 'GET', `/api/v1/goals/${goal.id}/progress`, 200);
  artifacts.push(
    saveApi(flowDir, '35-api-goal-before', `GET /api/v1/goals/${goal.id}/progress`, progressBefore),
  );

  const goalTaskTitle = `Tarefa da meta ${Date.now().toString(36).slice(-4)}`;
  const goalTask = await apiExpect(page, 'POST', '/api/v1/tasks', 201, {
    title: goalTaskTitle,
    projectId,
  });
  await page.reload({ waitUntil: 'domcontentloaded' });
  await page.getByRole('tab', { name: 'Tarefas' }).click();
  await page.getByRole('checkbox', { name: `Concluir ${goalTaskTitle}` }).click();
  await expect(page.getByRole('checkbox', { name: `Reabrir ${goalTaskTitle}` })).toBeChecked();
  await expect
    .poll(
      async () => {
        const progress = await apiExpect(page, 'GET', `/api/v1/goals/${goal.id}/progress`, 200);
        return progress.body.currentValue;
      },
      { timeout: 10_000, intervals: [250] },
    )
    .toBe(progressBefore.body.currentValue + 1);
  const progressAfter = await apiExpect(page, 'GET', `/api/v1/goals/${goal.id}/progress`, 200);
  artifacts.push(
    saveApi(flowDir, '35-api-goal-after', `GET /api/v1/goals/${goal.id}/progress`, progressAfter),
  );
  await page.goto(`${state.url}/metas/metas/${goal.id}`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('heading', { level: 1, name: goalTitle })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '35-meta-de-projeto')));

  // 13. Sino: um lembrete de projeto é entregue pelo job de produção.
  await apiExpect(page, 'POST', '/api/v1/reminders', 201, {
    title: projectName,
    dueAt: Date.now() - 60_000,
    entityType: 'project',
    entityId: projectId,
  });
  await expect
    .poll(
      async () => {
        const notifications = await apiExpect(page, 'GET', '/api/v1/notifications?limit=100', 200);
        return (notifications.body.items ?? []).some((item) => item.title === projectName);
      },
      { timeout: 150_000, intervals: [1_000] },
    )
    .toBe(true);
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  await expect(page.getByRole('button', { name: /^Notificações/u })).toHaveAccessibleName(
    /^Notificações, [1-9]\d* não lidas?$/u,
  );
  await page.getByRole('button', { name: /^Notificações/u }).click();
  const bell = page
    .getByRole('dialog')
    .filter({ has: page.getByRole('heading', { name: 'Notificações' }) });
  await expect(bell.getByText(projectName, { exact: true })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '36-sino')));
  await page.keyboard.press('Escape');

  // 14. Cartão na Início.
  const homeCard = page.getByRole('region', { name: 'Projetos', exact: true });
  await expect(homeCard).toBeVisible();
  await expect(homeCard.getByText('Em andamento')).toBeVisible();
  await expect(homeCard.getByRole('link', { name: projectName }).first()).toBeVisible();
  await expect(homeCard.getByText('Próximos prazos e marcos')).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '37-cartao-da-inicio')));

  // 15. Ctrl+K acha o projeto.
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('dialog', { name: 'Paleta de comandos' });
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder('Para onde vamos?').fill(projectName);
  const option = palette
    .getByRole('option')
    .filter({ hasText: projectName })
    .filter({ hasText: 'Projeto' })
    .first();
  await expect(option).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '38-paleta-com-projeto')));
  await option.click();
  await expect(page).toHaveURL(new RegExp(`/projetos/${projectId}$`, 'u'));
  await expect(page.getByRole('heading', { level: 1, name: projectName })).toBeVisible();

  // 16. Apagar o projeto (pelo menu do card) e desfazer.
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await page.getByRole('button', { name: `Ações de ${projectName}`, exact: true }).click();
  await page.getByRole('menuitem', { name: 'Apagar projeto' }).click();
  const deleteDialog = page.getByRole('alertdialog', { name: 'Apagar o projeto?' });
  await expect(deleteDialog).toBeVisible();
  await expect(deleteDialog).toContainText('voltam para Avulsas');
  await expect(deleteDialog).toContainText('nota');
  artifacts.push(...(await capture(page, flowDir, '39-apagar-projeto')));
  await deleteDialog.getByRole('button', { name: 'Apagar projeto' }).click();
  await expect(page.getByText('Projeto apagado').first()).toBeVisible();
  await expect(page.getByRole('article', { name: projectName })).toHaveCount(0);

  const tasksAfterDelete = await apiExpect(page, 'GET', '/api/v1/projects/tasks?limit=100', 200);
  const oldTask = (tasksAfterDelete.body.items ?? []).find((item) => item.id === goalTask.body.id);
  if (oldTask === undefined || oldTask.projectId !== null) {
    throw new Error('A tarefa apagada junto com o projeto deveria estar em Avulsas.');
  }
  artifacts.push(
    saveApi(
      flowDir,
      '39-api-tasks-after-delete',
      'GET /api/v1/projects/tasks?limit=100',
      tasksAfterDelete,
    ),
  );

  await page.getByRole('button', { name: 'Desfazer', exact: true }).first().click();
  await expect(page.getByText('Projeto restaurado').first()).toBeVisible();
  const restored = await apiExpect(page, 'GET', `/api/v1/projects/${projectId}`, 200);
  if (restored.body.name !== projectName) throw new Error('O desfazer não restaurou o projeto.');
  artifacts.push(
    saveApi(flowDir, '39-api-project-restored', `GET /api/v1/projects/${projectId}`, restored),
  );

  // 17. Tema escuro na lista e no detalhe.
  await page.goto(`${state.url}/`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('heading', { level: 1 }).click();
  await page.keyboard.press('Control+k');
  await expect(palette).toBeVisible();
  await palette.getByPlaceholder('Para onde vamos?').fill('tema escuro');
  await palette.getByRole('option').first().click();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
  await page.goto(`${state.url}/projetos/lista?cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  await expect(page.getByRole('article', { name: projectName })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '40-lista-escura')));
  await page.goto(`${state.url}/projetos/${projectId}`, { waitUntil: 'domcontentloaded' });
  artifacts.push(...(await capture(page, flowDir, '41-detalhe-escuro')));

  // 18. Rótulos e foco: ordem de Tab no quadro, nomes dos botões e o anúncio do status.
  await page.goto(`${state.url}/projetos?vista=quadro&cupula=${encodeURIComponent(cupolaId)}`, {
    waitUntil: 'domcontentloaded',
  });
  const cardMenu = page.getByRole('button', { name: `Ações de ${projectName}`, exact: true });
  let reachedByTab = false;
  for (let step = 0; step < 160; step += 1) {
    await page.keyboard.press('Tab');
    const label = await page.evaluate(
      () => document.activeElement?.getAttribute('aria-label') ?? '',
    );
    if (label === `Ações de ${projectName}`) {
      reachedByTab = true;
      break;
    }
  }
  if (!reachedByTab) throw new Error('O menu do card não é alcançável pela tecla Tab.');
  await expect(cardMenu).toBeFocused();
  const focusRing = await cardMenu.evaluate((element) => {
    const style = getComputedStyle(element);
    return { outlineWidth: style.outlineWidth, boxShadow: style.boxShadow };
  });
  if (focusRing.outlineWidth === '0px' && focusRing.boxShadow === 'none') {
    throw new Error('O botão do menu não mostra anel de foco.');
  }
  const menuBox = await cardMenu.boundingBox();
  if (menuBox === null || menuBox.width < 24 || menuBox.height < 24) {
    throw new Error(`O alvo do menu é pequeno demais: ${JSON.stringify(menuBox)}`);
  }
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menuitem', { name: 'Mover para…' })).toBeVisible();
  await expect(page.getByRole('menuitem', { name: 'Editar projeto' })).toBeVisible();
  artifacts.push(...(await capture(page, flowDir, '42-menu-do-card-por-teclado')));
  await page.keyboard.press('Escape');

  await page.goto(`${state.url}/projetos/${manualId}`, { waitUntil: 'domcontentloaded' });
  const manualHeading = page.getByRole('heading', { level: 1, name: manualName });
  await expect(manualHeading).toBeVisible();
  await expect(
    page.getByRole('progressbar', { name: `Progresso de ${manualName}` }),
  ).toHaveAttribute('aria-valuenow', '40');
  artifacts.push(...(await capture(page, flowDir, '43-aria-do-progresso')));

  const status = await apiExpect(
    page,
    'GET',
    `/api/v1/projects/statuses?cupolaId=${encodeURIComponent(cupolaId)}`,
    200,
  );
  artifacts.push(
    saveApi(
      flowDir,
      '43-api-statuses-final',
      `GET /api/v1/projects/statuses?cupolaId=${cupolaId}`,
      status,
    ),
  );

  // 18b. Membros com papel viewer/editor no mesmo banco (a tela do dono em leitura).
  await page.goto(`${state.url}/projetos/cupulas`, { waitUntil: 'domcontentloaded' });
  await page.getByRole('button', { name: `Membros de ${cupolaName}` }).click();
  const members = page.getByRole('dialog', { name: `Membros de ${cupolaName}` });
  await expect(members).toBeVisible();
  await expect(members).toContainText('Você');
  await expect(members).toContainText('Dono');
  await expect(members).toContainText('O compartilhamento real chega na fase de multiusuário.');
  artifacts.push(...(await capture(page, flowDir, '44-membros-da-cupola')));
  return {
    artifacts,
    summary: {
      cupolaId,
      projectId,
      manualId,
      goalId: goal.id,
      avulsaTitle,
      goalTaskTitle,
      metaAntes: progressBefore.body.currentValue,
      metaDepois: progressAfter.body.currentValue,
    },
  };
}
