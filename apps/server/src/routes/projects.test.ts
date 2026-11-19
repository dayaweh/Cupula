import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
import {
  API,
  PASSWORD,
  call,
  cleanup,
  readError,
  readItems,
  readJson,
  signedIn,
  text,
} from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes HTTP de Projetos (contrato da fase 6, seções 5.2, 5.3, 6.5 e 9.3 C1).
 *
 * Cobre o caminho do dono na fronteira da rota: cúpula e projeto no quadro, status por tipo
 * com `moveTo` e revisão, nota ligada e área do requester, apagar o projeto (tarefas para
 * "Avulsas" e nota de volta a pessoal), marcos, overview, 404 de id alheio/inexistente,
 * tetos e validação de entrada. A matriz de 404/403 com usuário sintético é provada nos
 * serviços (B2/B3); a sessão do cofre é de um usuário só (9.3).
 */

afterEach(cleanup);

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

async function createCupola(signed: Signed, name = 'Casa'): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/cupolas`, {
    cookie: signed.cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function createProject(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/projects`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

describe('cúpula, projeto e quadro (9.3 C1, item 1)', () => {
  it('cria uma cúpula e um projeto e os lê no quadro', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);

    const created = await createProject(signed, {
      cupolaId,
      name: 'Reforma da cozinha',
      description: 'Piso, bancada e armários',
      icon: '🍳',
      palette: 'amber',
      priority: 'high',
      startDay: '2027-01-10',
      dueDay: '2027-02-10',
    });
    const id = text(created.id);
    expect(created).toMatchObject({
      id,
      cupolaId,
      name: 'Reforma da cozinha',
      description: 'Piso, bancada e armários',
      icon: '🍳',
      palette: 'amber',
      priority: 'high',
      startDay: '2027-01-10',
      dueDay: '2027-02-10',
      isOverdue: false,
      progress: { percent: 0, mode: 'empty', done: 0, total: 0 },
      tasksOpen: 0,
      tasksDone: 0,
      tasksCancelled: 0,
      tasksRecurring: 0,
      milestoneCount: 0,
      lifeAreaId: null,
      pageId: null,
      note: null,
      manualProgress: null,
      closedAt: null,
      remindEnabled: true,
      revision: 1,
      milestones: [],
    });
    // Sem status escolhido, cai no primeiro `not_started` por posição (2.3).
    expect(record(created.status)).toMatchObject({
      cupolaId,
      name: 'Ideia',
      kind: 'not_started',
      palette: 'blue',
      position: 0,
      revision: 1,
    });

    const board = await call(signed.app, `${API}/projects?cupolaId=${cupolaId}`, {
      cookie: signed.cookie,
    });
    expect(board.status).toBe(200);
    const body = await readJson(board);
    expect(record(body.cupola)).toMatchObject({
      id: cupolaId,
      name: 'Casa',
      role: 'owner',
      projectCount: 1,
    });
    const columns = listOf(body.statuses);
    // Uma coluna por status na ordem, menos o cancelado (2.3).
    expect(columns.map((column) => record(column.status).name)).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
    ]);
    expect(listOf(columns[0]?.projects).map((card) => text(card.name))).toEqual([
      'Reforma da cozinha',
    ]);
    expect(body.archiveCount).toBe(0);

    const detail = await call(signed.app, `${API}/projects/${id}`, { cookie: signed.cookie });
    expect(await readJson(detail)).toMatchObject({ id, name: 'Reforma da cozinha', revision: 1 });
  });
});

describe('status por cúpula (9.3 C1, itens 2 e 3)', () => {
  it('lista, cria, renomeia, reordena e apaga com `moveTo`', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);

    const seeded = await readItems(
      await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
        cookie: signed.cookie,
      }),
    );
    expect(seeded.map((item) => [text(item.name), text(item.kind), item.position])).toEqual([
      ['Ideia', 'not_started', 0],
      ['Planejado', 'not_started', 1],
      ['Em andamento', 'active', 2],
      ['Pausado', 'paused', 3],
      ['Concluído', 'done', 4],
      ['Cancelado', 'cancelled', 5],
    ]);

    const createdResponse = await call(signed.app, `${API}/projects/statuses`, {
      cookie: signed.cookie,
      json: { cupolaId, name: 'Em revisão', kind: 'active', palette: 'teal' },
    });
    expect(createdResponse.status).toBe(201);
    const created = await readJson(createdResponse);
    const statusId = text(created.id);
    expect(created).toMatchObject({
      cupolaId,
      name: 'Em revisão',
      kind: 'active',
      palette: 'teal',
      position: 6,
      revision: 1,
    });

    // O tipo é fixo: `PATCH` muda nome e paleta, nunca `kind` (2.3).
    const renamed = await call(signed.app, `${API}/projects/statuses/${statusId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Revisão', palette: 'magenta' },
    });
    expect(renamed.status).toBe(200);
    expect(await readJson(renamed)).toMatchObject({
      name: 'Revisão',
      palette: 'magenta',
      kind: 'active',
      revision: 2,
    });

    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma',
      statusId,
    });
    expect(record(project.status)).toMatchObject({ id: statusId, name: 'Revisão' });

    const done = record(seeded.find((item) => item.name === 'Concluído'));
    const doneId = text(done.id);
    const order = seeded.map((item) => text(item.id));
    const reordered = await call(signed.app, `${API}/projects/statuses/order`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { cupolaId, ids: [statusId, ...order.filter((id) => id !== statusId)] },
    });
    expect(reordered.status).toBe(200);
    const afterOrder = await readItems(reordered);
    expect(afterOrder.map((item) => text(item.id))).toEqual([
      statusId,
      ...order.filter((id) => id !== statusId),
    ]);
    expect(afterOrder.map((item) => item.position)).toEqual([0, 1, 2, 3, 4, 5, 6]);

    // Com projeto, apagar sem destino é 409; destino de outra cúpula é 404.
    const blocked = await call(signed.app, `${API}/projects/statuses/${statusId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(blocked.status).toBe(409);
    const other = await createCupola(signed, 'Família');
    const foreignStatuses = await readItems(
      await call(signed.app, `${API}/projects/statuses?cupolaId=${text(other.id)}`, {
        cookie: signed.cookie,
      }),
    );
    const foreignMove = await call(
      signed.app,
      `${API}/projects/statuses/${statusId}?moveTo=${text(foreignStatuses[0]?.id)}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(foreignMove.status).toBe(404);

    const moved = await call(signed.app, `${API}/projects/statuses/${statusId}?moveTo=${doneId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(moved.status).toBe(200);
    expect((await readItems(moved)).map((item) => text(item.id))).not.toContain(statusId);
    const movedProject = await call(signed.app, `${API}/projects/${text(project.id)}`, {
      cookie: signed.cookie,
    });
    const detail = await readJson(movedProject);
    expect(record(detail.status)).toMatchObject({ id: doneId, kind: 'done' });
    expect(detail.closedAt).not.toBeNull();
  });

  it('PATCH de status com `baseRevision` desatualizado responde 409', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const statuses = await readItems(
      await call(signed.app, `${API}/projects/statuses?cupolaId=${text(space.id)}`, {
        cookie: signed.cookie,
      }),
    );
    const statusId = text(statuses[0]?.id);

    const first = await call(signed.app, `${API}/projects/statuses/${statusId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Ideia solta' },
    });
    expect(first.status).toBe(200);
    expect(await readJson(first)).toMatchObject({ name: 'Ideia solta', revision: 2 });

    const stale = await call(signed.app, `${API}/projects/statuses/${statusId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, name: 'Outra' },
    });
    expect(stale.status).toBe(409);
    const error = await readError(stale);
    expect(error.code).toBe('conflict');
    expect(error.details).toMatchObject({ currentRevision: 2 });
  });
});

describe('nota ligada e área por membro (9.3 C1, item 4)', () => {
  it('vincula e desvincula a nota e grava a área do requester', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId: text(space.id),
      name: 'Reforma da cozinha',
    });
    const projectId = text(project.id);
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-projetos');
    const page = signed.vault.services.pages.create(ctx, { title: 'Nota da reforma' });

    const linked = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, pageId: page.id },
    });
    expect(linked.status).toBe(200);
    const withNote = await readJson(linked);
    expect(withNote).toMatchObject({
      pageId: page.id,
      note: { pageId: page.id, title: 'Nota da reforma', deletedAt: null, myRole: 'owner' },
      revision: 2,
    });
    // A nota é plana e passa a pertencer à cúpula do projeto (2.2).
    expect(signed.vault.services.pages.get(ctx, page.id)).toMatchObject({
      cupolaId: text(space.id),
      parentId: null,
    });

    const areas = await readItems(
      await call(signed.app, `${API}/life-areas`, { cookie: signed.cookie }),
    );
    const areaId = text(areas[0]?.id);
    const withArea = await call(signed.app, `${API}/projects/${projectId}/area`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { lifeAreaId: areaId },
    });
    expect(withArea.status).toBe(200);
    expect(await readJson(withArea)).toMatchObject({ lifeAreaId: areaId });

    const cleared = await call(signed.app, `${API}/projects/${projectId}/area`, {
      method: 'PUT',
      cookie: signed.cookie,
      json: { lifeAreaId: null },
    });
    expect(await readJson(cleared)).toMatchObject({ lifeAreaId: null });

    const unlinked = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, pageId: null },
    });
    expect(unlinked.status).toBe(200);
    expect(await readJson(unlinked)).toMatchObject({ pageId: null, note: null, revision: 3 });
    expect(signed.vault.services.pages.get(ctx, page.id)).toMatchObject({
      cupolaId: null,
      parentId: null,
    });
  });
});

describe('apagar o projeto (9.3 C1, item 5)', () => {
  it('devolve as tarefas para Avulsas e a nota para pessoal, sem apagar nada', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId: text(space.id),
      name: 'Reforma da cozinha',
    });
    const projectId = text(project.id);
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-projetos');
    const milestone = signed.vault.services.projects.addMilestone(ctx, projectId, {
      title: 'Demolição',
      day: '2027-02-01',
    });
    const inMilestone = signed.vault.services.tasks.create(ctx, {
      title: 'Quebrar a parede',
      projectId,
      milestoneId: milestone.id,
    });
    const loose = signed.vault.services.tasks.create(ctx, {
      title: 'Comprar tinta',
      projectId,
    });
    const page = signed.vault.services.pages.create(ctx, { title: 'Nota da reforma' });
    const linked = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, pageId: page.id },
    });
    expect(linked.status).toBe(200);

    const deleted = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(deleted.status).toBe(200);
    expect(await readJson(deleted)).toEqual({ ok: true });

    const gone = await call(signed.app, `${API}/projects/${projectId}`, { cookie: signed.cookie });
    expect(gone.status).toBe(404);

    // As tarefas não são apagadas: voltam para "Avulsas" (2.2).
    expect(signed.vault.services.tasks.get(ctx, inMilestone.id)).toMatchObject({
      projectId: null,
      milestoneId: null,
    });
    expect(signed.vault.services.tasks.get(ctx, loose.id)).toMatchObject({ projectId: null });
    // A nota volta a ser pessoal do dono dos dados.
    expect(signed.vault.services.pages.get(ctx, page.id)).toMatchObject({
      cupolaId: null,
      parentId: null,
    });
  });
});

describe('marcos e grupos de tarefas (5.3)', () => {
  it('cria, edita e apaga marcos, devolvendo as tarefas para "Sem marco"', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId: text(space.id),
      name: 'Reforma da cozinha',
    });
    const projectId = text(project.id);
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-projetos');

    const added = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: '2027-02-01' },
    });
    expect(added.status).toBe(200);
    const withMilestone = await readJson(added);
    const milestones = listOf(withMilestone.milestones);
    expect(milestones).toHaveLength(1);
    const milestoneId = text(milestones[0]?.id);
    expect(milestones[0]).toMatchObject({
      projectId,
      title: 'Demolição',
      day: '2027-02-01',
      revision: 1,
    });
    expect(withMilestone.milestoneCount).toBe(1);

    const task = signed.vault.services.tasks.create(ctx, {
      title: 'Quebrar a parede',
      projectId,
      milestoneId,
    });
    const grouped = await call(signed.app, `${API}/projects/${projectId}/tasks`, {
      cookie: signed.cookie,
    });
    expect(grouped.status).toBe(200);
    const groups = listOf((await readJson(grouped)).groups);
    expect(
      groups.map((group) => (group.milestone === null ? null : record(group.milestone).title)),
    ).toEqual(['Demolição', null]);
    expect(listOf(groups[0]?.tasks).map((item) => text(item.id))).toEqual([task.id]);
    expect(listOf(groups[1]?.tasks)).toHaveLength(0);

    const detail = await call(signed.app, `${API}/projects/${projectId}`, {
      cookie: signed.cookie,
    });
    expect(await readJson(detail)).toMatchObject({
      progress: { percent: 0, mode: 'tasks', done: 0, total: 1 },
      tasksOpen: 1,
      milestoneCount: 1,
    });

    const edited = await call(
      signed.app,
      `${API}/projects/${projectId}/milestones/${milestoneId}`,
      {
        method: 'PATCH',
        cookie: signed.cookie,
        json: { baseRevision: 1, title: 'Demolição e entulho' },
      },
    );
    expect(edited.status).toBe(200);
    expect(listOf((await readJson(edited)).milestones)[0]).toMatchObject({
      title: 'Demolição e entulho',
      revision: 2,
    });

    const stale = await call(signed.app, `${API}/projects/${projectId}/milestones/${milestoneId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, title: 'Outro' },
    });
    expect(stale.status).toBe(409);
    expect((await readError(stale)).code).toBe('conflict');

    const removed = await call(
      signed.app,
      `${API}/projects/${projectId}/milestones/${milestoneId}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(removed.status).toBe(200);
    const afterRemove = await readJson(removed);
    expect(listOf(afterRemove.milestones)).toHaveLength(0);
    expect(afterRemove.milestoneCount).toBe(0);

    const afterGroups = await call(signed.app, `${API}/projects/${projectId}/tasks`, {
      cookie: signed.cookie,
    });
    const remaining = listOf((await readJson(afterGroups)).groups);
    expect(remaining).toHaveLength(1);
    expect(remaining[0]?.milestone).toBeNull();
    expect(listOf(remaining[0]?.tasks).map((item) => text(item.id))).toEqual([task.id]);
  });
});

describe('lista, arquivo e overview (9.3 C1, item 6)', () => {
  it('separa o quadro, a lista e o arquivo pelo tipo do status', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);
    const active = (
      await readItems(
        await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
          cookie: signed.cookie,
        }),
      )
    ).find((item) => item.name === 'Em andamento');
    const cancelled = (
      await readItems(
        await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
          cookie: signed.cookie,
        }),
      )
    ).find((item) => item.name === 'Cancelado');

    await createProject(signed, { cupolaId, name: 'Reforma', statusId: text(active?.id) });
    await createProject(signed, { cupolaId, name: 'Jardim', statusId: text(cancelled?.id) });

    const list = await call(signed.app, `${API}/projects?cupolaId=${cupolaId}&view=list`, {
      cookie: signed.cookie,
    });
    expect(list.status).toBe(200);
    expect((await readItems(list)).map((card) => text(card.name))).toEqual(['Reforma']);

    const archive = await call(signed.app, `${API}/projects?cupolaId=${cupolaId}&view=archive`, {
      cookie: signed.cookie,
    });
    expect((await readItems(archive)).map((card) => text(card.name))).toEqual(['Jardim']);

    const filtered = await call(
      signed.app,
      `${API}/projects?cupolaId=${cupolaId}&view=list&statusKind=active`,
      { cookie: signed.cookie },
    );
    expect((await readItems(filtered)).map((card) => text(card.name))).toEqual(['Reforma']);
  });

  it('devolve os ativos e os próximos prazos/marcos de 30 dias na overview', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);
    const statuses = await readItems(
      await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
        cookie: signed.cookie,
      }),
    );
    const statusId = (name: string): string =>
      text(statuses.find((item) => item.name === name)?.id);
    const days = (count: number): string =>
      formatDay(Date.now() + count * 86_400_000, 'America/Sao_Paulo');

    const reform = await createProject(signed, {
      cupolaId,
      name: 'Reforma',
      statusId: statusId('Em andamento'),
      dueDay: days(5),
    });
    await call(signed.app, `${API}/projects/${text(reform.id)}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: days(15) },
    });
    await createProject(signed, {
      cupolaId,
      name: 'Viagem',
      statusId: statusId('Pausado'),
      dueDay: days(3),
    });
    await createProject(signed, {
      cupolaId,
      name: 'Jardim',
      statusId: statusId('Cancelado'),
      dueDay: days(2),
    });
    await createProject(signed, {
      cupolaId,
      name: 'Longe',
      statusId: statusId('Em andamento'),
      dueDay: days(40),
    });

    const response = await call(signed.app, `${API}/projects/overview`, {
      cookie: signed.cookie,
    });
    expect(response.status).toBe(200);
    const overview = await readJson(response);
    expect(listOf(overview.active).map((card) => text(card.name))).toEqual(['Reforma', 'Longe']);
    expect(
      listOf(overview.upcoming).map((entry) => [text(entry.day), text(entry.title), entry.kind]),
    ).toEqual([
      [days(3), 'Viagem', 'deadline'],
      [days(5), 'Reforma', 'deadline'],
      [days(15), 'Demolição', 'milestone'],
    ]);
  });
});

describe('agenda do projeto (2.7)', () => {
  it('devolve o prazo e o marco como marcadores de dia inteiro na janela', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const days = (count: number): string =>
      formatDay(Date.now() + count * 86_400_000, 'America/Sao_Paulo');
    const project = await createProject(signed, {
      cupolaId: text(space.id),
      name: 'Reforma da cozinha',
      palette: 'amber',
      dueDay: days(3),
    });
    const projectId = text(project.id);
    await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: days(2) },
    });

    const from = Date.now();
    const to = from + 5 * 86_400_000;
    const response = await call(
      signed.app,
      `${API}/projects/${projectId}/agenda?from=${String(from)}&to=${String(to)}`,
      { cookie: signed.cookie },
    );
    expect(response.status).toBe(200);
    const items = await readItems(response);
    expect(items.map((item) => [item.kind, text(item.title), item.allDay])).toEqual([
      ['project', 'Reforma da cozinha · Demolição', true],
      ['project', 'Reforma da cozinha', true],
    ]);
    expect(items[1]).toMatchObject({
      palette: 'amber',
      icon: 'folder-kanban',
      meta: { projectId, projectName: 'Reforma da cozinha', projectItem: 'deadline' },
    });
  });
});

describe('tarefas de projeto e a visão "Tarefas" (5.3 e 5.4)', () => {
  it('cria tarefa com projeto e marco, muda de grupo e vê o progresso do projeto', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId: text(space.id),
      name: 'Reforma',
      palette: 'amber',
    });
    const projectId = text(project.id);
    const withMilestone = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: '2027-02-01' },
    });
    const milestoneId = text(listOf((await readJson(withMilestone)).milestones)[0]?.id);

    const createdResponse = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Quebrar a parede', projectId, milestoneId },
    });
    expect(createdResponse.status).toBe(201);
    const created = await readJson(createdResponse);
    const taskId = text(created.id);
    expect(created).toMatchObject({ projectId, milestoneId, status: 'open', revision: 1 });

    const freeResponse = await call(signed.app, `${API}/tasks`, {
      cookie: signed.cookie,
      json: { title: 'Comprar tinta', projectId },
    });
    expect(freeResponse.status).toBe(201);
    const freeId = text((await readJson(freeResponse)).id);

    // A tarefa de projeto entra no progresso automático do projeto (2.5).
    expect(
      await readJson(
        await call(signed.app, `${API}/projects/${projectId}`, { cookie: signed.cookie }),
      ),
    ).toMatchObject({
      progress: { percent: 0, mode: 'tasks', done: 0, total: 2 },
      tasksOpen: 2,
      tasksDone: 0,
    });

    // `move` troca o grupo e a posição numa escrita só (2.6).
    const moved = await call(signed.app, `${API}/tasks/${freeId}/move`, {
      cookie: signed.cookie,
      json: { beforeId: null, baseRevision: 1, milestoneId },
    });
    expect(moved.status).toBe(200);
    expect(await readJson(moved)).toMatchObject({ id: freeId, projectId, milestoneId });

    const grouped = listOf(
      (
        await readJson(
          await call(signed.app, `${API}/projects/${projectId}/tasks`, { cookie: signed.cookie }),
        )
      ).groups,
    );
    expect(
      grouped.map((group) =>
        group.milestone === null ? null : text(record(group.milestone).title),
      ),
    ).toEqual(['Demolição', null]);
    expect(listOf(grouped[0]?.tasks).map((task) => text(task.id))).toEqual([taskId, freeId]);
    expect(listOf(grouped[1]?.tasks)).toEqual([]);

    const completed = await call(signed.app, `${API}/tasks/${taskId}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 1 },
    });
    expect(completed.status).toBe(200);
    expect(
      await readJson(
        await call(signed.app, `${API}/projects/${projectId}`, { cookie: signed.cookie }),
      ),
    ).toMatchObject({
      progress: { percent: 50, mode: 'tasks', done: 1, total: 2 },
      tasksOpen: 1,
      tasksDone: 1,
    });
  });

  it('pagina a visão Tarefas por cursor, agrupa por projeto e fecha com Avulsas', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);
    const reforma = await createProject(signed, { cupolaId, name: 'Reforma', palette: 'amber' });
    const viagem = await createProject(signed, { cupolaId, name: 'Viagem', palette: 'teal' });
    const taskOf = async (title: string, projectId?: string): Promise<string> => {
      const response = await call(signed.app, `${API}/tasks`, {
        cookie: signed.cookie,
        json: projectId === undefined ? { title } : { title, projectId },
      });
      expect(response.status).toBe(201);
      return text((await readJson(response)).id);
    };
    const first = await taskOf('Comprar tinta', text(reforma.id));
    const second = await taskOf('Pintar parede', text(reforma.id));
    const third = await taskOf('Reservar hotel', text(viagem.id));
    const avulsa = await taskOf('Avulsa');

    const seen: Record<string, unknown>[] = [];
    let cursor: string | null = null;
    for (;;) {
      const query = cursor === null ? 'limit=2' : `limit=2&cursor=${cursor}`;
      const response = await call(signed.app, `${API}/projects/tasks?${query}`, {
        cookie: signed.cookie,
      });
      expect(response.status).toBe(200);
      const page = await readJson(response);
      seen.push(...listOf(page.items));
      cursor = page.nextCursor === null ? null : text(page.nextCursor);
      if (cursor === null) {
        break;
      }
    }

    // Duas páginas de dois, cada tarefa uma vez; Avulsas no fim (5.3).
    expect(seen.map((item) => text(item.id)).sort()).toEqual([first, second, third, avulsa].sort());
    expect(seen.at(-1)).toMatchObject({
      id: avulsa,
      projectId: null,
      projectName: null,
      projectPalette: null,
    });
    // Cada grupo é contíguo: o projeto não se repete depois de outro grupo.
    const groups = seen.map((item) => item.projectId);
    const runs = groups.filter((value, index) => value !== groups[index - 1]);
    expect(new Set(runs).size).toBe(runs.length);

    const reformaTasks = seen.filter((item) => item.projectId === text(reforma.id));
    expect(reformaTasks).toHaveLength(2);
    expect(reformaTasks[0]).toMatchObject({ projectName: 'Reforma', projectPalette: 'amber' });
    const viagemTask = seen.find((item) => item.id === third);
    expect(viagemTask).toMatchObject({ projectName: 'Viagem', projectPalette: 'teal' });

    // O filtro por projeto devolve só o grupo dele.
    const filtered = await readItems(
      await call(signed.app, `${API}/projects/tasks?projectId=${text(viagem.id)}`, {
        cookie: signed.cookie,
      }),
    );
    expect(filtered.map((item) => text(item.id))).toEqual([third]);
  });
});

describe('404 para id alheio ou inexistente (9.3 C1, item 7)', () => {
  it('responde 404 em toda rota com id de cúpula, status, projeto ou marco', async () => {
    const signed = await signedIn();
    const wide = 62 * 86_400_000;
    const from = Date.now();
    const cases: readonly (readonly [string, string, Record<string, unknown> | undefined])[] = [
      ['GET', `/cupolas/${MISSING_ID}`, undefined],
      ['PATCH', `/cupolas/${MISSING_ID}`, { baseRevision: 1, name: 'x' }],
      ['DELETE', `/cupolas/${MISSING_ID}`, undefined],
      ['GET', `/cupolas/${MISSING_ID}/members`, undefined],
      [
        'PATCH',
        `/cupolas/${MISSING_ID}/members/${MISSING_ID}`,
        { baseRevision: 1, role: 'editor' },
      ],
      ['DELETE', `/cupolas/${MISSING_ID}/members/${MISSING_ID}`, undefined],
      ['PATCH', `/projects/statuses/${MISSING_ID}`, { baseRevision: 1, name: 'x' }],
      ['DELETE', `/projects/statuses/${MISSING_ID}`, undefined],
      ['GET', `/projects/${MISSING_ID}`, undefined],
      ['PATCH', `/projects/${MISSING_ID}`, { baseRevision: 1, name: 'x' }],
      ['PUT', `/projects/${MISSING_ID}/area`, { lifeAreaId: null }],
      ['DELETE', `/projects/${MISSING_ID}`, undefined],
      ['GET', `/projects/${MISSING_ID}/tasks`, undefined],
      [
        'GET',
        `/projects/${MISSING_ID}/agenda?from=${String(from)}&to=${String(from + wide)}`,
        undefined,
      ],
      ['POST', `/projects/${MISSING_ID}/milestones`, { title: 'x', day: '2027-02-01' }],
      [
        'PATCH',
        `/projects/${MISSING_ID}/milestones/${MISSING_ID}`,
        { baseRevision: 1, title: 'x' },
      ],
      ['DELETE', `/projects/${MISSING_ID}/milestones/${MISSING_ID}`, undefined],
    ];
    for (const [method, route, body] of cases) {
      const response = await call(signed.app, `${API}${route}`, {
        method,
        cookie: signed.cookie,
        ...(body === undefined ? {} : { json: body }),
      });
      expect([route, response.status]).toEqual([route, 404]);
      expect((await readError(response)).code).toBe('not_found');
    }
  });

  it('id de outra cúpula ou de outro projeto responde 404, nunca confirma a existência', async () => {
    const signed = await signedIn();
    const casa = await createCupola(signed, 'Casa');
    const familia = await createCupola(signed, 'Família');
    const familyStatus = (
      await readItems(
        await call(signed.app, `${API}/projects/statuses?cupolaId=${text(familia.id)}`, {
          cookie: signed.cookie,
        }),
      )
    )[0];
    const foreignStatus = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: {
        cupolaId: text(casa.id),
        name: 'Com status de outra cúpula',
        statusId: text(familyStatus?.id),
      },
    });
    expect(foreignStatus.status).toBe(404);
    expect((await readError(foreignStatus)).code).toBe('not_found');

    const first = await createProject(signed, { cupolaId: text(casa.id), name: 'Primeiro' });
    const second = await createProject(signed, { cupolaId: text(casa.id), name: 'Segundo' });
    const added = await call(signed.app, `${API}/projects/${text(first.id)}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: '2027-02-01' },
    });
    const milestoneId = text(listOf((await readJson(added)).milestones)[0]?.id);
    const wrongProject = await call(
      signed.app,
      `${API}/projects/${text(second.id)}/milestones/${milestoneId}`,
      { method: 'DELETE', cookie: signed.cookie },
    );
    expect(wrongProject.status).toBe(404);
  });
});

describe('tetos e validação de entrada (9.3 C1, item 8)', () => {
  it('recusa o teto de 20 cúpulas com 409', async () => {
    const signed = await signedIn();
    for (let index = 1; index < 20; index += 1) {
      await createCupola(signed, `Cúpula ${String(index)}`);
    }
    const response = await call(signed.app, `${API}/cupolas`, {
      cookie: signed.cookie,
      json: { name: 'Além do teto' },
    });
    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe('conflict');
  });

  it('recusa o teto de 50 status na cúpula com 409', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);
    for (let index = 0; index < 44; index += 1) {
      const created = await call(signed.app, `${API}/projects/statuses`, {
        cookie: signed.cookie,
        json: { cupolaId, name: `Status ${String(index)}`, kind: 'active', palette: 'blue' },
      });
      expect(created.status).toBe(201);
    }
    const response = await call(signed.app, `${API}/projects/statuses`, {
      cookie: signed.cookie,
      json: { cupolaId, name: 'Além do teto', kind: 'active', palette: 'blue' },
    });
    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe('conflict');
  });

  it('recusa o teto de 100 projetos na cúpula com 409', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);
    for (let index = 0; index < 100; index += 1) {
      await createProject(signed, { cupolaId, name: `Projeto ${String(index)}` });
    }
    const response = await call(signed.app, `${API}/projects`, {
      cookie: signed.cookie,
      json: { cupolaId, name: 'Além do teto' },
    });
    expect(response.status).toBe(409);
    expect((await readError(response)).code).toBe('conflict');
  });

  it('valida a entrada do projeto, do status e do marco com 400', async () => {
    const signed = await signedIn();
    const space = await createCupola(signed);
    const cupolaId = text(space.id);

    for (const body of [
      { cupolaId, name: '' },
      { cupolaId, name: 'x', icon: 'https://exemplo.test/x.png' },
      { cupolaId, name: 'x', palette: 'roxo' },
      { cupolaId, name: 'x', startDay: '2027-02-10', dueDay: '2027-02-09' },
      { cupolaId, name: 'x', dueDay: '2027-02-30' },
      { cupolaId, name: 'x', manualProgress: 101 },
      { cupolaId, name: 'x', priority: 'urgente' },
      { cupolaId, name: 'x', progress: { percent: 50 } },
    ]) {
      const response = await call(signed.app, `${API}/projects`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
      expect((await readError(response)).code).toBe('validation_error');
    }

    const project = await createProject(signed, { cupolaId, name: 'Reforma' });
    const manual = await call(signed.app, `${API}/projects/${text(project.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, manualProgress: 30 },
    });
    expect(manual.status).toBe(200);
    // Com tarefa contável, o manual é recusado em vez de ignorado (2.5).
    const grant = await signed.vault.login(PASSWORD);
    const ctx = signed.vault.ctx(grant, 'teste-projetos');
    signed.vault.services.tasks.create(ctx, {
      title: 'Quebrar a parede',
      projectId: text(project.id),
    });
    const blocked = await call(signed.app, `${API}/projects/${text(project.id)}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 2, manualProgress: 30 },
    });
    expect(blocked.status).toBe(400);

    for (const body of [
      { cupolaId, name: '', kind: 'active', palette: 'blue' },
      { cupolaId, name: 'Status', kind: 'aberto', palette: 'blue' },
      { cupolaId, name: 'Status', kind: 'active', palette: 'roxo' },
    ]) {
      const response = await call(signed.app, `${API}/projects/statuses`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
    }

    for (const body of [
      { title: '', day: '2027-02-01' },
      { title: 'Demolição', day: '2027-02-30' },
    ]) {
      const response = await call(signed.app, `${API}/projects/${text(project.id)}/milestones`, {
        cookie: signed.cookie,
        json: body,
      });
      expect([JSON.stringify(body), response.status]).toEqual([JSON.stringify(body), 400]);
    }

    // Janela da agenda além dos 62 dias é 400, como no feed (2.7).
    const wide = await call(
      signed.app,
      `${API}/projects/${text(project.id)}/agenda?from=0&to=${String(63 * 86_400_000)}`,
      { cookie: signed.cookie },
    );
    expect(wide.status).toBe(400);
  });
});
