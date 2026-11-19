import { afterEach, describe, expect, it } from 'vitest';
import { formatDay } from '@cupula/domain';
import { API, call, cleanup, readItems, readJson, signedIn, text } from '../test-helpers.ts';
import type { Signed } from '../test-helpers.ts';

/**
 * Testes HTTP das integrações de Projetos (contrato da fase 6, seções 2.7 a 2.9, 4.7, 5.3,
 * 5.6 e 9.3 C3): a meta com fonte `project` sobe ao concluir tarefa e congela ao fechar o
 * projeto; a agenda lê a fonte `projects` com cor e nome do projeto na tarefa; o sino do prazo
 * e do marco sai do horizonte de verdade; a busca acha o projeto e a Início o mostra.
 *
 * A sessão é a do cofre (um usuário só): as rotas provam a jornada do dono. O horizonte roda
 * pelo `Scheduler` do cofre, como o laço de produção — nenhum mock de job.
 */

afterEach(cleanup);

const TIME_ZONE = 'America/Sao_Paulo';
const DAY = 86_400_000;

function days(count: number): string {
  return formatDay(Date.now() + count * DAY, TIME_ZONE);
}

function record(value: unknown): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new Error('Esperava um objeto.');
  }
  return Object.fromEntries(Object.entries(value));
}

function listOf(value: unknown): Record<string, unknown>[] {
  return Array.isArray(value) ? value.map(record) : [];
}

async function createCupola(signed: Signed, name = 'Casa'): Promise<string> {
  const response = await call(signed.app, `${API}/cupolas`, {
    cookie: signed.cookie,
    json: { name },
  });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

async function createProject(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/projects`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function statusIdOf(signed: Signed, cupolaId: string, name: string): Promise<string> {
  const items = await readItems(
    await call(signed.app, `${API}/projects/statuses?cupolaId=${cupolaId}`, {
      cookie: signed.cookie,
    }),
  );
  const status = items.find((item) => item.name === name);
  return text(status?.id);
}

async function createTask(
  signed: Signed,
  body: Readonly<Record<string, unknown>>,
): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/tasks`, { cookie: signed.cookie, json: body });
  expect(response.status).toBe(201);
  return readJson(response);
}

async function goalDetail(signed: Signed, goalId: string): Promise<Record<string, unknown>> {
  const response = await call(signed.app, `${API}/goals/${goalId}`, { cookie: signed.cookie });
  expect(response.status).toBe(200);
  return readJson(response);
}

describe('meta com fonte projeto (2.8 e I4)', () => {
  it('sobe ao concluir a tarefa e congela no cancelamento do projeto', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma da cozinha',
      palette: 'amber',
      dueDay: days(10),
    });
    const projectId = text(project.id);

    // Meta numérica com unidade fixa "tarefas" e projeto obrigatório (2.8).
    const created = await call(signed.app, `${API}/goals`, {
      cookie: signed.cookie,
      json: {
        title: 'Concluir 10 tarefas da Reforma',
        kind: 'numeric',
        source: 'project',
        projectId,
        unit: 'tarefas',
        startValue: 0,
        targetValue: 10,
        startDay: days(-5),
      },
    });
    expect(created.status).toBe(201);
    const goal = await readJson(created);
    const goalId = text(goal.id);
    expect(goal).toMatchObject({
      source: 'project',
      projectId,
      unit: 'tarefas',
      projectRemoved: false,
      projectCancelled: false,
      progress: { currentValue: 0, percent: 0 },
    });

    const task = await createTask(signed, { title: 'Quebrar a parede', projectId });
    const completed = await call(signed.app, `${API}/tasks/${text(task.id)}/complete`, {
      method: 'POST',
      cookie: signed.cookie,
      json: { baseRevision: 1 },
    });
    expect(completed.status).toBe(200);

    // Um check-in de tarefa concluída vale 1 na meta (2.8).
    expect(await goalDetail(signed, goalId)).toMatchObject({
      progress: { currentValue: 1, percent: 10 },
      projectRemoved: false,
      projectCancelled: false,
    });

    // Cancelar o projeto marca a meta e congela o valor no `closed_at` (2.8).
    const cancelled = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: { baseRevision: 1, statusId: await statusIdOf(signed, cupolaId, 'Cancelado') },
    });
    expect(cancelled.status).toBe(200);
    expect(await goalDetail(signed, goalId)).toMatchObject({
      progress: { currentValue: 1 },
      projectCancelled: true,
    });

    // A lista também resolve a meta de projeto (mesma leitura em lote, sem N+1).
    const listed = listOf(
      (await readJson(await call(signed.app, `${API}/goals`, { cookie: signed.cookie }))).items,
    );
    expect(listed.find((item) => item.id === goalId)).toMatchObject({
      projectId,
      progress: { currentValue: 1 },
      projectCancelled: true,
    });
  });
});

describe('agenda com a fonte projects e a tarefa do projeto (2.7 e I2)', () => {
  it('devolve prazo e marco como marcadores e a tarefa com a cor e o nome do projeto', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma',
      palette: 'amber',
      dueDay: days(3),
    });
    const projectId = text(project.id);
    const milestone = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: days(4) },
    });
    const milestoneId = text(listOf((await readJson(milestone)).milestones)[0]?.id);
    const task = await createTask(signed, {
      title: 'Comprar tinta',
      projectId,
      dueDate: days(2),
    });
    const taskId = text(task.id);

    const from = Date.now();
    const to = from + 5 * DAY;
    const feed = await call(
      signed.app,
      `${API}/agenda/feed?from=${String(from)}&to=${String(to)}&sources=projects,tasks`,
      { cookie: signed.cookie },
    );
    expect(feed.status).toBe(200);
    const items = listOf((await readJson(feed)).items);

    // Prazo (título = projeto) e marco (título = "Projeto · Marco") na fonte `projects`.
    const deadline = items.find(
      (item) =>
        record(item.meta).projectItem === 'deadline' && record(item.meta).projectId === projectId,
    );
    if (deadline === undefined) {
      throw new Error('faltou o marcador do prazo');
    }
    expect(deadline).toMatchObject({
      kind: 'project',
      title: 'Reforma',
      palette: 'amber',
      icon: 'folder-kanban',
      allDay: true,
    });
    expect(record(deadline.meta)).toMatchObject({
      projectId,
      projectName: 'Reforma',
      projectItem: 'deadline',
    });
    expect(record(deadline.meta)['milestoneId']).toBeUndefined();

    const milestoneItem = items.find((item) => record(item.meta).milestoneId === milestoneId);
    expect(milestoneItem).toMatchObject({
      kind: 'project',
      title: 'Reforma · Demolição',
      palette: 'amber',
      meta: { projectId, projectName: 'Reforma', projectItem: 'milestone' },
    });

    // A tarefa do projeto leva a paleta e o nome do projeto no chip (2.7).
    const taskItem = items.find((item) => record(item.meta).taskId === taskId);
    expect(taskItem).toMatchObject({
      kind: 'task',
      title: 'Comprar tinta',
      palette: 'amber',
      meta: { projectId, projectName: 'Reforma', projectPalette: 'amber' },
    });
  });
});

describe('sino do prazo e do marco pelo horizonte (2.9 e I5)', () => {
  it('o job cria as pendentes e apagar o projeto as tira', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma',
      dueDay: days(3),
    });
    const projectId = text(project.id);
    const added = await call(signed.app, `${API}/projects/${projectId}/milestones`, {
      cookie: signed.cookie,
      json: { title: 'Demolição', day: days(4) },
    });
    const milestoneId = text(listOf((await readJson(added)).milestones)[0]?.id);

    // O job já existe desde a abertura do cofre; uma rodada do agendador é a do laço real.
    const tick = await signed.vault.scheduler.tick();
    expect(tick.failed).toBe(0);

    const pending = await readItems(
      await call(signed.app, `${API}/reminders?status=pending&source=project`, {
        cookie: signed.cookie,
      }),
    );
    expect(
      pending
        .map((item) => [item.entityType, item.entityId])
        .sort((left, right) => String(left[0]).localeCompare(String(right[0]))),
    ).toEqual([
      ['project', projectId],
      ['project_milestone', milestoneId],
    ]);

    // Apagar o projeto limpa o prazo e os marcos na mesma transação (4.7).
    const removed = await call(signed.app, `${API}/projects/${projectId}`, {
      method: 'DELETE',
      cookie: signed.cookie,
    });
    expect(removed.status).toBe(200);
    expect(
      await readItems(
        await call(signed.app, `${API}/reminders?status=pending&source=project`, {
          cookie: signed.cookie,
        }),
      ),
    ).toEqual([]);
  });
});

describe('busca e Início com projeto (2.9, I6 e I8)', () => {
  it('acha o projeto pelo nome e o mostra no cartão e na overview', async () => {
    const signed = await signedIn();
    const cupolaId = await createCupola(signed);
    const active = await statusIdOf(signed, cupolaId, 'Em andamento');
    const project = await createProject(signed, {
      cupolaId,
      name: 'Reforma da cozinha',
      description: 'Piso, bancada e armários',
      palette: 'amber',
      dueDay: days(3),
      statusId: active,
    });
    const projectId = text(project.id);

    const search = await call(signed.app, `${API}/search?q=Reforma&entityTypes=project`, {
      cookie: signed.cookie,
    });
    expect(search.status).toBe(200);
    const hits = listOf((await readJson(search)).items);
    expect(hits).toMatchObject([
      { entityType: 'project', entityId: projectId, title: 'Reforma da cozinha' },
    ]);

    // A overview da Início traz o ativo e o prazo de 30 dias (4.4 e 5.3).
    const overview = await readJson(
      await call(signed.app, `${API}/projects/overview`, { cookie: signed.cookie }),
    );
    expect(listOf(overview.active).map((card) => card.id)).toEqual([projectId]);
    expect(
      listOf(overview.upcoming).find(
        (entry) => entry.projectId === projectId && entry.kind === 'deadline',
      ),
    ).toMatchObject({ title: 'Reforma da cozinha', day: days(3), palette: 'amber' });
  });
});

describe('sessão e proteções comuns nas rotas da integração', () => {
  it('sem sessão as rotas respondem 401', async () => {
    const signed = await signedIn();
    expect((await call(signed.app, `${API}/goals`)).status).toBe(401);
    expect(
      (
        await call(
          signed.app,
          `${API}/agenda/feed?from=${String(Date.now())}&to=${String(Date.now() + DAY)}`,
        )
      ).status,
    ).toBe(401);
    expect((await call(signed.app, `${API}/search?q=Reforma`)).status).toBe(401);
    expect((await call(signed.app, `${API}/projects/overview`)).status).toBe(401);
  });
});
