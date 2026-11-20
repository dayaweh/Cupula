import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  events,
  lifeAreas as lifeAreaRows,
  newId,
  pages,
  projectMilestones as projectMilestoneRows,
  tasks,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import type { TaskStatus } from '@cupula/contracts';
import { addDays, DEFAULT_TIME_ZONE, formatDay, zonedDateTimeToInstant } from '../calendar-time.ts';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import type { CupolaSummary } from '@cupula/contracts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import type { ProjectStatusesService } from './project-statuses.ts';
import { refreshReminderHorizon } from './reminder-horizon.ts';
import { createRemindersService } from './reminders.ts';
import type { RemindersService } from './reminders.ts';
import { createProjectsService } from './projects.ts';
import type { ProjectsService } from './projects.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

/**
 * Projetos (contrato da fase 6, seções 2.2 a 2.6, 4.4 e 6.2), na ordem de testes da 9.2:
 * CRUD e filtros do quadro/lista/arquivo; status de outra cúpula 404; nota ligada;
 * `setArea` por membro; apagar projeto; apagar marco; overview; matriz de papéis.
 *
 * O caso "apagar status com `moveTo` recalcula o `closed_at`" (item 3 da 9.2) abre este
 * arquivo, porque é aqui que o projeto é observado pelo método público. As cúpulas e os
 * membros vêm do `CupolasService`; as tarefas são semeadas no banco, como manda a divisão
 * de pistas (o vínculo do lado das tarefas é de B5). O usuário sintético vive no mesmo
 * banco, sem sessão de navegador (2.1 e 6.7).
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let cupolas: CupolasService;
let statuses: ProjectStatusesService;
let projects: ProjectsService;
let activity: ActivityService;
let tasksService: TasksService;
let reminders: RemindersService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-projects-teste')),
    filesKey: Buffer.alloc(32, 71),
    dbKey: Buffer.alloc(32, 72),
    logger: silentLogger,
    now: env.clock.now,
  });
  cupolas = createCupolasService(core);
  statuses = createProjectStatusesService(core);
  projects = createProjectsService(core);
  activity = createActivityService(core);
  tasksService = createTasksService(core);
  reminders = createRemindersService(core);
  // A cúpula pessoal é semeada na abertura do cofre na produção; aqui o cofre novo nasce
  // sem ela, então a semente do banco é chamada como `ensurePersonal` faria (2.1).
  cupolas.ensurePersonal(ctx);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function ctxOf(userId: string): Ctx {
  return userCtx(userId, 'req-teste', env.clock.now);
}

/** `Casa` com os seis status padrão, criada pelo serviço de cúpulas (B2). */
function casa(): CupolaSummary {
  return cupolas.create(ctx, { name: 'Casa' });
}

function statusIdOf(cupolaId: string, name: string, who: Ctx = ctx): string {
  const status = statuses.list(who, cupolaId).items.find((item) => item.name === name);
  if (status === undefined) {
    throw new Error(`faltou o status ${name}`);
  }
  return status.id;
}

/** Tarefa semeada direto no banco: o vínculo pelo serviço de tarefas é da pista B5. */
function seedTask(options: {
  userId?: string;
  title?: string;
  projectId?: string | null;
  milestoneId?: string | null;
  status?: TaskStatus;
  rrule?: string | null;
  parentId?: string | null;
  dueDate?: string | null;
  position?: number;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(tasks)
    .values({
      id,
      userId: options.userId ?? ctx.userId,
      title: options.title ?? 'Comprar tinta',
      projectId: options.projectId ?? null,
      milestoneId: options.milestoneId ?? null,
      status: options.status ?? 'open',
      rrule: options.rrule ?? null,
      parentId: options.parentId ?? null,
      dueDate: options.dueDate ?? null,
      position: options.position ?? 0,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedMilestone(projectId: string, title: string, day: string): string {
  const milestone = projects.addMilestone(ctx, projectId, { title, day });
  return milestone.id;
}

describe('apagar status com moveTo recalcula o closed_at (9.2 item 3)', () => {
  it('move os projetos e ajusta o fechamento; o desfazer devolve status e projetos', () => {
    const space = casa();
    const activeStatus = statusIdOf(space.id, 'Em andamento');
    const doneStatus = statusIdOf(space.id, 'Concluído');
    const open = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Aberto',
      statusId: activeStatus,
      dueDay: '2027-02-01',
    });
    const closed = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Já fechado',
      statusId: activeStatus,
      dueDay: '2027-02-02',
    });
    const at = env.clock.now();
    projects.update(ctx, closed.id, closed.revision, { statusId: doneStatus });
    expect(projects.get(ctx, closed.id).closedAt).toBe(at);
    env.clock.advance(60_000);
    const movedAt = env.clock.now();

    // Sem `moveTo`, com projeto, o apagar é recusado.
    expect(() => {
      statuses.remove(ctx, activeStatus);
    }).toThrow(ConflictError);

    statuses.remove(ctx, activeStatus, doneStatus);

    // O projeto que estava no status apagado foi para "Concluído" e fechou agora.
    expect(projects.get(ctx, open.id).status.id).toBe(doneStatus);
    expect(projects.get(ctx, open.id).closedAt).toBe(movedAt);
    // O que já estava fechado não foi tocado pela remoção (2.3).
    expect(projects.get(ctx, closed.id).closedAt).toBe(at);
    expect(statuses.list(ctx, space.id).items.map((status) => status.id)).not.toContain(
      activeStatus,
    );

    // O desfazer devolve o status e o status/`closed_at` de cada projeto (3.4).
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_status_delete', entityId: activeStatus })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(statuses.list(ctx, space.id).items.map((status) => status.id)).toContain(activeStatus);
    expect(projects.get(ctx, open.id)).toMatchObject({
      status: { id: activeStatus },
      closedAt: null,
    });
    expect(projects.get(ctx, closed.id)).toMatchObject({
      status: { id: doneStatus },
      closedAt: at,
    });
  });
});

describe('criar, ler, editar e filtrar projetos (9.2 item 1)', () => {
  it('cria com os campos da 2.2 e o status padrão `not_started` por posição', () => {
    const space = casa();
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: '  Reforma da cozinha ',
      description: 'Trocar o piso e a bancada',
      icon: '🏠',
      palette: 'amber',
      priority: 'high',
      startDay: '2027-02-01',
      dueDay: '2027-03-20',
      remindEnabled: false,
    });

    expect(project).toMatchObject({
      cupolaId: space.id,
      name: 'Reforma da cozinha',
      description: 'Trocar o piso e a bancada',
      icon: '🏠',
      palette: 'amber',
      priority: 'high',
      startDay: '2027-02-01',
      dueDay: '2027-03-20',
      remindEnabled: false,
      closedAt: null,
      manualProgress: null,
      pageId: null,
      note: null,
      milestones: [],
      tasksOpen: 0,
      tasksDone: 0,
      tasksCancelled: 0,
      tasksRecurring: 0,
      milestoneCount: 0,
      lifeAreaId: null,
      isOverdue: false,
      progress: { percent: 0, mode: 'empty', done: 0, total: 0 },
      status: { name: 'Ideia', kind: 'not_started', position: 0 },
      revision: 1,
    });
    expect(projects.get(ctx, project.id)).toEqual(project);

    // O atraso é derivado no servidor: prazo no passado e status fora de done/cancelled.
    const overdue = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Atrasado',
      dueDay: '2026-01-01',
    });
    expect(overdue.isOverdue).toBe(true);

    // Criado direto num status fechado, o projeto já nasce com `closed_at` (2.3).
    const doneStatus = statusIdOf(space.id, 'Concluído');
    const bornClosed = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Entregue',
      statusId: doneStatus,
    });
    expect(bornClosed).toMatchObject({ status: { id: doneStatus }, closedAt: env.clock.now() });
    // Concluído não conta como atrasado, mesmo com prazo no passado (2.5).
    const finishedLate = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Feito com atraso',
      statusId: doneStatus,
      dueDay: '2026-01-01',
    });
    expect(finishedLate.isOverdue).toBe(false);

    // Sem `cupolaId`, o projeto nasce na cúpula pessoal e o quadro padrão é o dela (5.3).
    const personalProject = projects.create(ctx, { name: 'Meu projeto' });
    expect(personalProject.cupolaId).toBe(cupolas.ensurePersonal(ctx).id);
    expect(
      projects
        .board(ctx, undefined)
        .statuses.flatMap((group) => group.projects)
        .map((card) => card.name),
    ).toContain('Meu projeto');
  });

  it('edita com revisão otimista e recalcula o closed_at ao entrar e sair de done', () => {
    const space = casa();
    const doneStatus = statusIdOf(space.id, 'Concluído');
    const activeStatus = statusIdOf(space.id, 'Em andamento');
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      startDay: '2027-02-01',
      dueDay: '2027-02-10',
    });

    const renamed = projects.update(ctx, project.id, project.revision, {
      name: 'Reforma da cozinha',
      description: null,
      priority: 'medium',
    });
    expect(renamed).toMatchObject({
      name: 'Reforma da cozinha',
      description: null,
      priority: 'medium',
      revision: project.revision + 1,
    });
    expect(() => projects.update(ctx, project.id, project.revision, { name: 'Outra' })).toThrow(
      ConflictError,
    );

    const at = env.clock.now();
    const closed = projects.update(ctx, project.id, renamed.revision, { statusId: doneStatus });
    expect(closed).toMatchObject({ status: { id: doneStatus }, closedAt: at });
    const reopened = projects.update(ctx, project.id, closed.revision, {
      statusId: activeStatus,
    });
    expect(reopened).toMatchObject({ status: { id: activeStatus }, closedAt: null });

    // O prazo nunca fica antes do início, nem na edição parcial.
    expect(() =>
      projects.update(ctx, project.id, reopened.revision, { dueDay: '2027-01-31' }),
    ).toThrow(ValidationError);
  });

  it('quadro, lista e arquivo: colunas por status, ordem dos tipos e filtros', () => {
    const space = casa();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const ideia = statusIdOf(space.id, 'Ideia');
    const active = statusIdOf(space.id, 'Em andamento');
    const paused = statusIdOf(space.id, 'Pausado');
    const done = statusIdOf(space.id, 'Concluído');
    const cancelled = statusIdOf(space.id, 'Cancelado');

    const make = (name: string, statusId: string, dueDay: string | null, description?: string) =>
      projects.create(ctx, {
        cupolaId: space.id,
        name,
        statusId,
        ...(dueDay === null ? {} : { dueDay }),
        ...(description === undefined ? {} : { description }),
      });

    const idea = make('Pintar a sala', ideia, addDays(today, 1));
    const doing = make('Trocar o piso', active, addDays(today, 20), 'Piso de madeira');
    const late = make('Bancada', active, addDays(today, -1));
    const onHold = make('Armários', paused, null);
    const finished = make('Demolição', done, addDays(today, -2));
    const dropped = make('Jardim', cancelled, null);

    const board = projects.board(ctx, space.id);
    // Uma coluna por status na ordem, menos `cancelled` (2.3).
    expect(board.statuses.map((group) => group.status.name)).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
    ]);
    expect(board.statuses.flatMap((group) => group.projects.map((card) => card.name))).toEqual([
      'Pintar a sala',
      'Bancada',
      'Trocar o piso',
      'Armários',
      'Demolição',
    ]);
    expect(board.archiveCount).toBe(1);
    expect(board.cupola).toMatchObject({ id: space.id, role: 'owner', projectCount: 6 });

    // Lista: agrupada por tipo na ordem `not_started`, `active`, `paused`, `done`.
    expect(projects.list(ctx, space.id).items.map((card) => card.name)).toEqual([
      'Pintar a sala',
      'Bancada',
      'Trocar o piso',
      'Armários',
      'Demolição',
    ]);
    // Arquivo: só cancelados, do fechamento mais recente.
    expect(projects.archive(ctx, space.id).items.map((card) => card.name)).toEqual(['Jardim']);

    // Filtro pelo tipo do status, nunca pelo nome que a pessoa deu.
    expect(
      projects.list(ctx, space.id, { statusKind: 'active' }).items.map((card) => card.name),
    ).toEqual(['Bancada', 'Trocar o piso']);
    // Filtro de prazo no fuso do usuário.
    const dueNames = (due: 'overdue' | 'week' | 'month' | 'none') =>
      projects.list(ctx, space.id, { due }).items.map((card) => card.name);
    expect(dueNames('overdue')).toEqual(['Bancada']);
    expect(dueNames('week')).toEqual(['Pintar a sala']);
    expect(dueNames('month')).toEqual(['Pintar a sala', 'Trocar o piso']);
    expect(dueNames('none')).toEqual(['Armários']);
    // Busca por nome e por descrição (sem achar por texto que não está em nenhum).
    expect(projects.list(ctx, space.id, { q: 'COZINHA' }).items).toEqual([]);
    expect(projects.list(ctx, space.id, { q: 'piso' }).items.map((card) => card.name)).toEqual([
      'Trocar o piso',
    ]);
    expect(projects.list(ctx, space.id, { q: 'sala' }).items.map((card) => card.name)).toEqual([
      'Pintar a sala',
    ]);

    expect([idea.id, doing.id, late.id, onHold.id, finished.id, dropped.id]).toHaveLength(6);
  });
});

describe('status de outra cúpula responde 404 (9.2 item 4)', () => {
  it('recusa status de outra cúpula na criação e na edição', () => {
    const casaSpace = casa();
    const family = cupolas.create(ctx, { name: 'Família' });
    const foreign = statusIdOf(family.id, 'Em andamento');

    expect(() =>
      projects.create(ctx, { cupolaId: casaSpace.id, name: 'Reforma', statusId: foreign }),
    ).toThrow(NotFoundError);

    const project = projects.create(ctx, { cupolaId: casaSpace.id, name: 'Reforma' });
    expect(() => projects.update(ctx, project.id, project.revision, { statusId: foreign })).toThrow(
      NotFoundError,
    );
    // E o status do projeto continua o de origem.
    expect(projects.get(ctx, project.id).status.name).toBe('Ideia');
  });
});

/** Página pessoal semeada direto: o serviço de páginas é da pista B4. */
function seedPage(
  userId: string,
  options: { title?: string; parentId?: string | null; cupolaId?: string | null } = {},
): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(pages)
    .values({
      id,
      userId,
      title: options.title ?? 'Nota da reforma',
      titleKey: `nota-${id.slice(-6)}`,
      parentId: options.parentId ?? null,
      cupolaId: options.cupolaId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function pageRow(pageId: string): { cupolaId: string | null; parentId: string | null } {
  const row = handle.db
    .select({ cupolaId: pages.cupolaId, parentId: pages.parentId })
    .from(pages)
    .where(eq(pages.id, pageId))
    .get();
  if (row === undefined) {
    throw new Error('página ausente');
  }
  return row;
}

describe('nota ligada: vincular e desvincular (9.2 item 5)', () => {
  it('converte a página pessoal em nota da cúpula e devolve a pessoal ao desvincular', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const pageId = seedPage(ctx.userId);

    const linked = projects.update(ctx, project.id, project.revision, { pageId });
    expect(linked).toMatchObject({
      pageId,
      note: { pageId, title: 'Nota da reforma', deletedAt: null, myRole: 'owner' },
    });
    // A nota é plana e passa a pertencer à cúpula do projeto (2.2).
    expect(pageRow(pageId)).toEqual({ cupolaId: space.id, parentId: null });

    const unlinked = projects.update(ctx, project.id, linked.revision, { pageId: null });
    expect(unlinked).toMatchObject({ pageId: null, note: null });
    expect(pageRow(pageId)).toEqual({ cupolaId: null, parentId: null });

    // O desfazer da nota religa a página e devolve o vínculo do projeto (3.4).
    const entries = activity.list(ctx, {
      limit: 20,
      entityType: 'project_note',
      entityId: project.id,
    });
    const unlinkEntry = entries.items.at(0);
    activity.undo(ctx, unlinkEntry?.id ?? '');
    expect(projects.get(ctx, project.id).note).toMatchObject({ pageId });
    expect(pageRow(pageId)).toEqual({ cupolaId: space.id, parentId: null });
  });

  it('trocar a nota devolve a antiga a pessoal, fecha o acesso do membro e o dono religa', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'viewer');
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const first = seedPage(ctx.userId, { title: 'Nota A' });
    const second = seedPage(ctx.userId, { title: 'Nota B' });

    const linked = projects.update(ctx, project.id, project.revision, { pageId: first });
    const swapped = projects.update(ctx, project.id, linked.revision, { pageId: second });

    expect(swapped).toMatchObject({ pageId: second, note: { pageId: second } });
    expect(pageRow(first)).toEqual({ cupolaId: null, parentId: null });
    expect(pageRow(second)).toEqual({ cupolaId: space.id, parentId: null });
    expect(() => env.vault.services.pages.get(ctxOf(maria), first)).toThrow(NotFoundError);

    const relinked = projects.update(ctx, project.id, swapped.revision, { pageId: first });
    expect(relinked).toMatchObject({ pageId: first, note: { pageId: first } });
    expect(pageRow(first)).toEqual({ cupolaId: space.id, parentId: null });
  });

  it('só aceita página pessoal sem filhos, um projeto por nota e da mesma cúpula', () => {
    const space = casa();
    const other = cupolas.create(ctx, { name: 'Família' });
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const sibling = projects.create(ctx, { cupolaId: space.id, name: 'Pintura' });

    // Página com subpágina não vira nota.
    const parentPage = seedPage(ctx.userId, { title: 'Pai' });
    seedPage(ctx.userId, { title: 'Filha', parentId: parentPage });
    expect(() =>
      projects.update(ctx, project.id, project.revision, { pageId: parentPage }),
    ).toThrow(ConflictError);

    // A página na lixeira é recusada.
    const trashPage = seedPage(ctx.userId, { title: 'Na lixeira' });
    handle.db
      .update(pages)
      .set({ deletedAt: env.clock.now() })
      .where(eq(pages.id, trashPage))
      .run();
    expect(() => projects.update(ctx, project.id, project.revision, { pageId: trashPage })).toThrow(
      ConflictError,
    );

    // A página de outro usuário responde 404 (não confirma existência).
    const maria = syntheticUser('Maria');
    const foreignPage = seedPage(maria, { title: 'Da Maria' });
    expect(() =>
      projects.update(ctx, project.id, project.revision, { pageId: foreignPage }),
    ).toThrow(NotFoundError);

    // Um projeto por nota: a segunda ligação é recusada.
    const pageId = seedPage(ctx.userId, { title: 'Nota única' });
    const linked = projects.update(ctx, project.id, project.revision, { pageId });
    expect(() => projects.update(ctx, sibling.id, sibling.revision, { pageId })).toThrow(
      ConflictError,
    );

    // A nota de um projeto não pode estar em outra cúpula.
    const otherPage = seedPage(ctx.userId, { title: 'Já na cúpula', cupolaId: other.id });
    expect(() => projects.update(ctx, project.id, linked.revision, { pageId: otherPage })).toThrow(
      ConflictError,
    );
  });

  it('criar já com a nota ligada e o detalhe avisa a nota na lixeira', () => {
    const space = casa();
    const pageId = seedPage(ctx.userId);
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma', pageId });
    expect(project.note).toMatchObject({ pageId, deletedAt: null, myRole: 'owner' });
    expect(pageRow(pageId).cupolaId).toBe(space.id);

    // A nota na lixeira continua visível no projeto, com a data e o papel de quem vê (2.2).
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'viewer');
    const trashedAt = env.clock.now() + 1_000;
    handle.db.update(pages).set({ deletedAt: trashedAt }).where(eq(pages.id, pageId)).run();
    expect(projects.get(ctxOf(maria), project.id).note).toMatchObject({
      pageId,
      deletedAt: trashedAt,
      myRole: 'viewer',
    });
  });

  it('o desfazer do vínculo devolve a página a pessoal', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const pageId = seedPage(ctx.userId);

    projects.update(ctx, project.id, project.revision, { pageId });
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_note', entityId: project.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(projects.get(ctx, project.id).pageId).toBeNull();
    expect(pageRow(pageId)).toEqual({ cupolaId: null, parentId: null });
  });
});

function seedLifeArea(userId: string, name = 'Casa'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(lifeAreaRows).values({ id, userId, name, createdAt: now, updatedAt: now }).run();
  return id;
}

describe('a área da vida é de cada membro (9.2 item 6)', () => {
  it('grava só a linha do requester; card e filtro usam a área de quem pede', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'viewer');
    const mariaCtx = ctxOf(maria);
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });

    const ownerArea = env.vault.services.lifeAreas.list(ctx).items[0]?.id;
    if (ownerArea === undefined) {
      throw new Error('faltaram as áreas padrão');
    }
    const mariaArea = seedLifeArea(maria, 'Estudos');

    projects.setArea(ctx, project.id, ownerArea);
    // `viewer` também organiza a própria área: não é 403 (4.4).
    projects.setArea(mariaCtx, project.id, mariaArea);

    expect(projects.get(ctx, project.id).lifeAreaId).toBe(ownerArea);
    expect(projects.get(mariaCtx, project.id).lifeAreaId).toBe(mariaArea);
    expect(projects.board(ctx, space.id).statuses.flatMap((group) => group.projects)).toMatchObject(
      [{ lifeAreaId: ownerArea }],
    );
    expect(
      projects.board(mariaCtx, space.id).statuses.flatMap((group) => group.projects),
    ).toMatchObject([{ lifeAreaId: mariaArea }]);

    // O filtro de área é o do requester.
    expect(
      projects.list(ctx, space.id, { areaId: ownerArea }).items.map((card) => card.id),
    ).toEqual([project.id]);
    expect(projects.list(ctx, space.id, { areaId: mariaArea }).items).toEqual([]);
    expect(
      projects.list(mariaCtx, space.id, { areaId: mariaArea }).items.map((card) => card.id),
    ).toEqual([project.id]);

    // Área de outro usuário responde 404 e não muda a linha de ninguém.
    const strangerArea = seedLifeArea(syntheticUser('Estranho'));
    expect(() => projects.setArea(ctx, project.id, strangerArea)).toThrow(NotFoundError);

    // Limpar remove só a linha do requester; a do dono fica.
    projects.setArea(mariaCtx, project.id, null);
    expect(projects.get(mariaCtx, project.id).lifeAreaId).toBeNull();
    expect(projects.get(ctx, project.id).lifeAreaId).toBe(ownerArea);

    // O desfazer devolve a escolha anterior (3.4).
    const entry = activity
      .list(mariaCtx, { limit: 20, entityType: 'project_area', entityId: project.id })
      .items.at(0);
    activity.undo(mariaCtx, entry?.id ?? '');
    expect(projects.get(mariaCtx, project.id).lifeAreaId).toBe(mariaArea);
  });

  it('criar com `lifeAreaId` grava a área do criador', () => {
    const space = casa();
    const area = env.vault.services.lifeAreas.list(ctx).items[1]?.id;
    if (area === undefined) {
      throw new Error('faltaram as áreas padrão');
    }
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      lifeAreaId: area,
    });
    expect(project.lifeAreaId).toBe(area);
    expect(projects.list(ctx, space.id, { areaId: area }).items.map((card) => card.id)).toEqual([
      project.id,
    ]);
  });
});

describe('apagar projeto (9.2 item 7)', () => {
  it('desliga tarefas, apaga marcos e áreas, devolve a nota a pessoal; desfazer religa tudo', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'editor');
    const mariaCtx = ctxOf(maria);
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const milestoneId = seedMilestone(project.id, 'Demolição', '2027-02-10');
    const ownerTask = seedTask({ projectId: project.id, milestoneId });
    const mariaTask = seedTask({ userId: maria, projectId: project.id, milestoneId });
    const pageId = seedPage(ctx.userId);
    const area = seedLifeArea(maria, 'Casa');
    projects.setArea(mariaCtx, project.id, area);
    const withNote = projects.update(ctx, project.id, project.revision, { pageId });
    expect(withNote.pageId).toBe(pageId);

    // Só o dono apaga; `editor` recebe 403.
    expect(() => {
      projects.remove(mariaCtx, project.id);
    }).toThrow(ForbiddenError);

    projects.remove(ctx, project.id);

    expect(() => projects.get(ctx, project.id)).toThrow(NotFoundError);
    // As tarefas não são apagadas: voltam para "Avulsas" na mesma transação (2.2).
    expect(tasksService.get(ctx, ownerTask).projectId).toBeNull();
    expect(taskLinks(ownerTask)).toEqual({ projectId: null, milestoneId: null });
    expect(tasksService.get(mariaCtx, mariaTask).projectId).toBeNull();
    expect(taskLinks(mariaTask)).toEqual({ projectId: null, milestoneId: null });
    // A nota volta a ser pessoal e a área do membro some.
    expect(pageRow(pageId)).toEqual({ cupolaId: null, parentId: null });

    // O desfazer devolve projeto, marcos, áreas, nota e o vínculo de cada tarefa (3.4).
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');

    expect(projects.get(ctx, project.id)).toMatchObject({
      pageId,
      milestoneCount: 1,
      lifeAreaId: null,
      status: { name: 'Ideia' },
    });
    expect(projects.get(mariaCtx, project.id).lifeAreaId).toBe(area);
    expect(pageRow(pageId)).toEqual({ cupolaId: space.id, parentId: null });
    expect(tasksService.get(ctx, ownerTask).projectId).toBe(project.id);
    expect(taskLinks(ownerTask)).toEqual({ projectId: project.id, milestoneId });
    expect(tasksService.get(mariaCtx, mariaTask).projectId).toBe(project.id);
    expect(taskLinks(mariaTask)).toEqual({ projectId: project.id, milestoneId });
    expect(
      projects.tasks(ctx, project.id).groups.map((group) => group.milestone?.title ?? null),
    ).toEqual(['Demolição', null]);
  });

  it('desfazer com a nota já ligada a outro projeto responde 409 e não reverte o resto', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const milestoneId = seedMilestone(project.id, 'Demolição', '2027-02-10');
    const pageId = seedPage(ctx.userId);
    projects.update(ctx, project.id, project.revision, { pageId });

    projects.remove(ctx, project.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.at(0);

    // Outro projeto religa a mesma nota antes do desfazer (R12).
    const sibling = projects.create(ctx, { cupolaId: space.id, name: 'Pintura' });
    projects.update(ctx, sibling.id, sibling.revision, { pageId });

    expect(() => activity.undo(ctx, entry?.id ?? '')).toThrow(ConflictError);
    // Nada do desfazer ficou pela metade: o projeto continua apagado e a nota, no irmão.
    expect(() => projects.get(ctx, project.id)).toThrow(NotFoundError);
    expect(projects.get(ctx, sibling.id).pageId).toBe(pageId);
    expect(seedMilestoneRow(milestoneId)?.deletedAt).not.toBeNull();
  });
});

/** Linha de marco lida direto: o projeto pode estar apagado e o detalhe não existe. */
function seedMilestoneRow(milestoneId: string): { deletedAt: number | null } | undefined {
  const row = handle.db
    .select({ deletedAt: projectMilestoneRows.deletedAt })
    .from(projectMilestoneRows)
    .where(eq(projectMilestoneRows.id, milestoneId))
    .get();
  return row;
}

/**
 * Vínculo da tarefa lido direto: o `TaskSummary` da fase 2 ainda não devolve `milestoneId`
 * e o vínculo do lado das tarefas é da pista B5.
 */
function taskLinks(taskId: string): { projectId: string | null; milestoneId: string | null } {
  const row = handle.db
    .select({ projectId: tasks.projectId, milestoneId: tasks.milestoneId })
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .get();
  if (row === undefined) {
    throw new Error('tarefa ausente');
  }
  return row;
}

describe('marcos: criar, editar, apagar e devolver tarefas (9.2 item 8)', () => {
  it('ordena por data e apagar o marco devolve as tarefas para "Sem marco" com desfazer', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const later = projects.addMilestone(ctx, project.id, {
      title: 'Pintura',
      day: '2027-03-01',
    });
    const earlier = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: '2027-02-01',
    });
    const atLater = seedTask({ projectId: project.id, milestoneId: later.id, title: 'Pintar' });
    const atEarlier = seedTask({
      projectId: project.id,
      milestoneId: earlier.id,
      title: 'Quebrar',
    });
    const loose = seedTask({ projectId: project.id, title: 'Comprar tinta', position: 0 });
    const cancelledTask = seedTask({
      projectId: project.id,
      title: 'Desistida',
      status: 'cancelled',
      position: 1,
    });

    const groups = projects.tasks(ctx, project.id).groups;
    expect(groups.map((group) => group.milestone?.title ?? null)).toEqual([
      'Demolição',
      'Pintura',
      null,
    ]);
    expect(groups.map((group) => group.tasks.map((task) => task.id))).toEqual([
      [atEarlier],
      [atLater],
      [loose, cancelledTask],
    ]);
    expect(groups[1]?.tasks[0]).toMatchObject({ milestoneId: later.id });

    const edited = projects.updateMilestone(ctx, project.id, later.id, later.revision, {
      title: 'Acabamento',
      day: '2027-03-05',
    });
    expect(edited).toMatchObject({ title: 'Acabamento', day: '2027-03-05', revision: 2 });
    expect(() =>
      projects.updateMilestone(ctx, project.id, later.id, later.revision, { title: 'Outro' }),
    ).toThrow(ConflictError);

    // Marco de outro projeto responde 404.
    const sibling = projects.create(ctx, { cupolaId: space.id, name: 'Pintura' });
    expect(() => projects.updateMilestone(ctx, sibling.id, later.id, 1, { title: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      projects.removeMilestone(ctx, sibling.id, later.id);
    }).toThrow(NotFoundError);

    projects.removeMilestone(ctx, project.id, earlier.id);
    // A tarefa não é apagada: volta para "Sem marco" (2.6).
    expect(tasksService.get(ctx, atEarlier).id).toBe(atEarlier);
    expect(taskLinks(atEarlier)).toEqual({ projectId: project.id, milestoneId: null });
    expect(
      projects.tasks(ctx, project.id).groups.map((group) => group.milestone?.title ?? null),
    ).toEqual(['Acabamento', null]);
    expect(projects.get(ctx, project.id).milestoneCount).toBe(1);

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_milestone_delete', entityId: earlier.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(taskLinks(atEarlier)).toEqual({ projectId: project.id, milestoneId: earlier.id });
    expect(
      projects.tasks(ctx, project.id).groups.map((group) => group.milestone?.title ?? null),
    ).toEqual(['Demolição', 'Acabamento', null]);
  });
});

describe('progresso automático e manual (2.5)', () => {
  it('conta tarefas contáveis e deixa o manual só sem tarefa contável', () => {
    const space = casa();
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      manualProgress: 40,
    });
    // Sem tarefa contável, o manual vale e o modo é `manual`.
    expect(projects.get(ctx, project.id).progress).toEqual({
      percent: 40,
      mode: 'manual',
      done: 0,
      total: 0,
    });

    const openTask = seedTask({ projectId: project.id, title: 'Aberta' });
    seedTask({ projectId: project.id, title: 'Feita', status: 'done' });
    seedTask({ projectId: project.id, title: 'Cancelada', status: 'cancelled' });
    seedTask({ projectId: project.id, title: 'Recorrente', rrule: 'FREQ=WEEKLY' });
    seedTask({ projectId: project.id, title: 'Feita também', status: 'done' });
    const detail = projects.get(ctx, project.id);
    // Contáveis: 3 (duas feitas e uma aberta); cancelada e recorrente ficam fora (2.5).
    expect(detail.progress).toEqual({ percent: 67, mode: 'tasks', done: 2, total: 3 });
    expect(projects.progress(ctx, project.id)).toEqual(detail.progress);
    expect(detail).toMatchObject({
      tasksOpen: 2,
      tasksDone: 2,
      tasksCancelled: 1,
      tasksRecurring: 1,
    });
    // Com tarefa contável, a API recusa o manual (400) em vez de ignorar em silêncio.
    expect(() => projects.update(ctx, project.id, detail.revision, { manualProgress: 60 })).toThrow(
      ValidationError,
    );

    // O manual volta a valer quando a última contável sai (aqui, cancelando a aberta).
    handle.db.update(tasks).set({ status: 'cancelled' }).where(eq(tasks.id, openTask)).run();
    expect(projects.progress(ctx, project.id)).toEqual({
      percent: 100,
      mode: 'tasks',
      done: 2,
      total: 2,
    });
  });
});

describe('overview da Início (9.2 item 9)', () => {
  it('devolve até três ativos e os próximos prazos/marcos de 30 dias de todas as cúpulas', () => {
    const space = casa();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const active = statusIdOf(space.id, 'Em andamento');
    const paused = statusIdOf(space.id, 'Pausado');
    const cancelled = statusIdOf(space.id, 'Cancelado');

    const reform = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      statusId: active,
      dueDay: addDays(today, 5),
    });
    projects.addMilestone(ctx, reform.id, { title: 'Demolição', day: addDays(today, 15) });
    projects.create(ctx, {
      cupolaId: space.id,
      name: 'Viagem',
      statusId: paused,
      dueDay: addDays(today, 3),
    });
    projects.create(ctx, {
      cupolaId: space.id,
      name: 'Jardim',
      statusId: cancelled,
      dueDay: addDays(today, 2),
    });
    projects.create(ctx, {
      cupolaId: space.id,
      name: 'Longe',
      statusId: active,
      dueDay: addDays(today, 40),
    });
    // A cúpula pessoal também entra: o overview varre todas as cúpulas acessíveis (5.3).
    const personal = cupolas.ensurePersonal(ctx);
    projects.create(ctx, {
      cupolaId: personal.id,
      name: 'Meu projeto',
      statusId: statusIdOf(personal.id, 'Em andamento'),
      dueDay: addDays(today, 25),
    });
    // Cúpula de outra pessoa não entra.
    const mariaCtx = ctxOf(syntheticUser('Maria'));
    const mariaSpace = cupolas.ensurePersonal(mariaCtx);
    projects.create(mariaCtx, {
      cupolaId: mariaSpace.id,
      name: 'Da Maria',
      statusId: statusIdOf(mariaSpace.id, 'Em andamento', mariaCtx),
      dueDay: addDays(today, 1),
    });

    const overview = projects.overview(ctx);
    expect(overview.active.map((card) => card.name)).toEqual(['Reforma', 'Meu projeto', 'Longe']);
    expect(overview.upcoming.map((entry) => [entry.day, entry.title, entry.kind])).toEqual([
      [addDays(today, 3), 'Viagem', 'deadline'],
      [addDays(today, 5), 'Reforma', 'deadline'],
      [addDays(today, 15), 'Demolição', 'milestone'],
      [addDays(today, 25), 'Meu projeto', 'deadline'],
    ]);
    expect(overview.upcoming.at(2)).toMatchObject({
      projectId: reform.id,
      projectName: 'Reforma',
      palette: 'blue',
    });
  });
});

describe('aba Agenda do projeto (2.7)', () => {
  it('junta prazo, marcos, tarefas com data e blocos ligados na janela', () => {
    const space = casa();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const active = statusIdOf(space.id, 'Em andamento');
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      statusId: active,
      palette: 'teal',
      dueDay: addDays(today, 2),
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: addDays(today, 4),
    });
    const task = seedTask({
      projectId: project.id,
      title: 'Comprar tinta',
      dueDate: addDays(today, 1),
    });
    seedTask({
      projectId: project.id,
      title: 'Cancelada',
      dueDate: addDays(today, 1),
      status: 'cancelled',
    });

    const calendar = env.vault.services.calendars.list(ctx).items[0];
    if (calendar === undefined) {
      throw new Error('faltou o calendário padrão');
    }
    const startAt = env.clock.now() + 3 * 60 * 60_000;
    const eventId = newId();
    handle.db
      .insert(events)
      .values({
        id: eventId,
        userId: ctx.userId,
        calendarId: calendar.id,
        title: 'Bloco da tinta',
        startAt,
        endAt: startAt + 60 * 60_000,
        timeZone: DEFAULT_TIME_ZONE,
        taskId: task,
        createdAt: env.clock.now(),
        updatedAt: env.clock.now(),
      })
      .run();

    const from = env.clock.now() - 24 * 60 * 60_000;
    const to = env.clock.now() + 10 * 24 * 60 * 60_000;
    const agenda = projects.agenda(ctx, project.id, { from, to });
    const kinds = agenda.items.map((item) => item.kind);
    expect(kinds).toEqual(['event', 'task', 'project', 'project']);

    const block = agenda.items[0];
    expect(block).toMatchObject({ id: eventId, meta: { eventId, taskId: task } });
    const occurrence = agenda.items[1];
    expect(occurrence).toMatchObject({
      id: task,
      kind: 'task',
      allDay: true,
      palette: 'teal',
      meta: {
        taskId: task,
        projectId: project.id,
        projectName: 'Reforma',
        projectPalette: 'teal',
      },
    });
    expect(agenda.items[2]).toMatchObject({
      id: project.id,
      kind: 'project',
      title: 'Reforma',
      allDay: true,
      palette: 'teal',
      icon: 'folder-kanban',
      meta: { projectId: project.id, projectItem: 'deadline' },
    });
    expect(agenda.items[3]).toMatchObject({
      id: milestone.id,
      title: 'Reforma · Demolição',
      meta: { projectId: project.id, milestoneId: milestone.id, projectItem: 'milestone' },
    });

    // A janela é a mesma do feed: mais de 62 dias é recusado.
    expect(() =>
      projects.agenda(ctx, project.id, { from, to: from + 63 * 24 * 60 * 60_000 }),
    ).toThrow(ValidationError);
  });

  it('inclui tarefa no primeiro e no último dia da janela', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const firstDay = '2027-02-01';
    const lastDay = '2027-02-28';
    const first = seedTask({ projectId: project.id, title: 'Primeiro', dueDate: firstDay });
    const last = seedTask({ projectId: project.id, title: 'Último', dueDate: lastDay });
    seedTask({ projectId: project.id, title: 'Antes', dueDate: '2027-01-31' });
    seedTask({ projectId: project.id, title: 'Depois', dueDate: '2027-03-01' });

    const from = zonedDateTimeToInstant(firstDay, '00:00', DEFAULT_TIME_ZONE);
    const to = zonedDateTimeToInstant('2027-03-01', '00:00', DEFAULT_TIME_ZONE);
    const items = projects.agenda(ctx, project.id, { from, to }).items;
    expect(items.map((item) => item.id)).toEqual([first, last]);
    expect(items[0]?.start).toBe(from);
    expect(items[1]?.start).toBe(zonedDateTimeToInstant(lastDay, '00:00', DEFAULT_TIME_ZONE));
  });
});

describe('matriz de papéis do projeto (6.2)', () => {
  it('viewer lê e só muda a própria área; editor edita conteúdo; owner apaga; estranho 404', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    const joao = syntheticUser('João');
    const mariaCtx = ctxOf(maria);
    const joaoCtx = ctxOf(joao);
    const strangerCtx = ctxOf(syntheticUser('Estranho'));
    cupolas.addMember(ctx, space.id, maria, 'viewer');
    cupolas.addMember(ctx, space.id, joao, 'editor');
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const milestone = seedMilestone(
      project.id,
      'Demolição',
      addDays(formatDay(env.clock.now(), DEFAULT_TIME_ZONE), 3),
    );
    const from = env.clock.now() - 24 * 60 * 60_000;
    const to = env.clock.now() + 10 * 24 * 60 * 60_000;

    // `viewer` lê tudo e escolhe a própria área.
    expect(projects.get(mariaCtx, project.id).id).toBe(project.id);
    expect(
      projects.board(mariaCtx, space.id).statuses.flatMap((group) => group.projects),
    ).toHaveLength(1);
    expect(projects.list(mariaCtx, space.id).items).toHaveLength(1);
    expect(projects.archive(mariaCtx, space.id).items).toEqual([]);
    expect(projects.tasks(mariaCtx, project.id).groups.at(-1)?.milestone).toBeNull();
    expect(projects.agenda(mariaCtx, project.id, { from, to }).items).toHaveLength(1);
    expect(projects.progress(mariaCtx, project.id).mode).toBe('empty');
    expect(() => projects.setArea(mariaCtx, project.id, null)).not.toThrow();

    // `viewer` recebe 403 em toda escrita de projeto e marco.
    expect(() => projects.create(mariaCtx, { cupolaId: space.id, name: 'X' })).toThrow(
      ForbiddenError,
    );
    expect(() => projects.update(mariaCtx, project.id, project.revision, { name: 'X' })).toThrow(
      ForbiddenError,
    );
    expect(() =>
      projects.addMilestone(mariaCtx, project.id, { title: 'X', day: '2027-02-01' }),
    ).toThrow(ForbiddenError);
    expect(() =>
      projects.updateMilestone(mariaCtx, project.id, milestone, 1, { title: 'X' }),
    ).toThrow(ForbiddenError);
    expect(() => {
      projects.removeMilestone(mariaCtx, project.id, milestone);
    }).toThrow(ForbiddenError);
    expect(() => {
      projects.remove(mariaCtx, project.id);
    }).toThrow(ForbiddenError);

    // `editor` cria e edita conteúdo, mas não apaga projeto.
    const byEditor = projects.create(joaoCtx, {
      cupolaId: space.id,
      name: 'Do João',
      statusId: statusIdOf(space.id, 'Em andamento', joaoCtx),
    });
    expect(byEditor).toMatchObject({ name: 'Do João', status: { kind: 'active' } });
    const renamed = projects.update(joaoCtx, project.id, project.revision, { name: 'Reforma 2' });
    expect(renamed.name).toBe('Reforma 2');
    const added = projects.addMilestone(joaoCtx, project.id, {
      title: 'Pintura',
      day: '2027-03-01',
    });
    expect(
      projects.updateMilestone(joaoCtx, project.id, added.id, added.revision, {
        title: 'Acabamento',
      }).title,
    ).toBe('Acabamento');
    projects.removeMilestone(joaoCtx, project.id, added.id);
    expect(() => {
      projects.remove(joaoCtx, project.id);
    }).toThrow(ForbiddenError);

    // Não-membro não confirma existência: 404 em leitura e em escrita.
    expect(() => projects.get(strangerCtx, project.id)).toThrow(NotFoundError);
    expect(() => projects.tasks(strangerCtx, project.id)).toThrow(NotFoundError);
    expect(() => projects.agenda(strangerCtx, project.id, { from, to })).toThrow(NotFoundError);
    expect(() => projects.progress(strangerCtx, project.id)).toThrow(NotFoundError);
    expect(() => projects.board(strangerCtx, space.id)).toThrow(NotFoundError);
    expect(() => projects.setArea(strangerCtx, project.id, null)).toThrow(NotFoundError);
    expect(() => projects.update(strangerCtx, project.id, renamed.revision, { name: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      projects.remove(strangerCtx, project.id);
    }).toThrow(NotFoundError);
    expect(() => projects.create(strangerCtx, { cupolaId: space.id, name: 'X' })).toThrow(
      NotFoundError,
    );
    expect(() =>
      projects.addMilestone(strangerCtx, project.id, { title: 'X', day: '2027-02-01' }),
    ).toThrow(NotFoundError);
  });
});

describe('visão "Tarefas" de /projetos (2.10 e 5.3)', () => {
  it('agrupa por projeto com "Avulsas" no fim e pagina por cursor sem repetir', () => {
    const space = casa();
    const other = cupolas.create(ctx, { name: 'Família' });
    const reforma = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const viagem = projects.create(ctx, { cupolaId: other.id, name: 'Viagem' });
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'viewer');

    const own = seedTask({ title: 'Avulsa minha' });
    const first = seedTask({ title: 'Comprar tinta', projectId: reforma.id, position: 0 });
    const second = seedTask({
      userId: maria,
      title: 'Pintar parede',
      projectId: reforma.id,
      position: 1,
    });
    const travel = seedTask({ title: 'Reservar hotel', projectId: viagem.id });
    // Tarefa avulsa de outra pessoa não entra na visão de quem pediu (2.4).
    seedTask({ userId: maria, title: 'Avulsa da Maria' });

    const all = projects.allTasks(ctx, { limit: 100 }).items;
    expect(all.map((item) => item.id).sort()).toEqual([own, first, second, travel].sort());

    // Cada grupo é contíguo e "Avulsas" fecha a lista (5.3).
    const groups = all.map((item) => item.projectId);
    const runs = groups.filter((value, index) => value !== groups[index - 1]);
    expect(new Set(runs).size).toBe(runs.length);
    expect(groups.at(-1)).toBeNull();
    expect(all.at(-1)?.title).toBe('Avulsa minha');

    // Nome e paleta do projeto acompanham a tarefa; Avulsas vem nulo.
    const byId = new Map(all.map((item) => [item.id, item]));
    expect(byId.get(first)).toMatchObject({
      projectName: 'Reforma',
      projectPalette: reforma.palette,
      projectId: reforma.id,
    });
    expect(byId.get(travel)).toMatchObject({
      projectName: 'Viagem',
      projectPalette: viagem.palette,
    });
    expect(byId.get(own)).toMatchObject({
      projectId: null,
      projectName: null,
      projectPalette: null,
    });

    // Cursor: duas páginas de dois itens dão a lista inteira, uma vez cada.
    const firstPage = projects.allTasks(ctx, { limit: 2 });
    expect(firstPage.items).toHaveLength(2);
    const cursor = firstPage.nextCursor;
    if (cursor === null) {
      throw new Error('faltou o cursor da primeira página');
    }
    const secondPage = projects.allTasks(ctx, { limit: 2, cursor });
    expect(secondPage.items).toHaveLength(2);
    expect(secondPage.nextCursor).toBeNull();
    expect([...firstPage.items, ...secondPage.items].map((item) => item.id)).toEqual(
      all.map((item) => item.id),
    );
  });

  it('filtra por cúpula, projeto, tipo do status, área e prazo', () => {
    const space = casa();
    const other = cupolas.create(ctx, { name: 'Família' });
    const active = statusIdOf(space.id, 'Em andamento');
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);
    const reforma = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      statusId: active,
      dueDay: addDays(today, -1),
    });
    const viagem = projects.create(ctx, { cupolaId: other.id, name: 'Viagem' });
    const reformaTask = seedTask({ title: 'Comprar tinta', projectId: reforma.id });
    const travelTask = seedTask({ title: 'Reservar hotel', projectId: viagem.id });
    const avulsa = seedTask({ title: 'Avulsa' });

    const area = seedLifeArea(ctx.userId, 'Reforma');
    projects.setArea(ctx, reforma.id, area);

    expect(projects.allTasks(ctx, { limit: 100 }).items.map((i) => i.id)).toContain(avulsa);
    expect(
      projects.allTasks(ctx, { limit: 100, cupolaId: space.id }).items.map((i) => i.id),
    ).toEqual([reformaTask]);
    expect(
      projects.allTasks(ctx, { limit: 100, projectId: reforma.id }).items.map((i) => i.id),
    ).toEqual([reformaTask]);
    expect(
      projects.allTasks(ctx, { limit: 100, statusKind: 'active' }).items.map((i) => i.id),
    ).toEqual([reformaTask]);
    expect(projects.allTasks(ctx, { limit: 100, areaId: area }).items.map((i) => i.id)).toEqual([
      reformaTask,
    ]);
    // O prazo é o do projeto: a avulsa não tem prazo, então `overdue` a deixa de fora.
    // O prazo é o do projeto: a avulsa não tem projeto, então fica fora de qualquer filtro
    // de projeto. `overdue` pega o projeto vencido; `none`, o projeto sem prazo.
    expect(projects.allTasks(ctx, { limit: 100, due: 'overdue' }).items.map((i) => i.id)).toEqual([
      reformaTask,
    ]);
    expect(projects.allTasks(ctx, { limit: 100, due: 'none' }).items.map((i) => i.id)).toEqual([
      travelTask,
    ]);
    // Projeto de outra cúpula continua acessível: sou dono das duas.
    expect(
      projects.allTasks(ctx, { limit: 100, cupolaId: other.id }).items.map((i) => i.id),
    ).toEqual([travelTask]);
  });
});

describe('sino do prazo e dos marcos (I5 e 4.7)', () => {
  /** Chaves `entidade:id` das pendentes do sino, ordenadas. */
  function pendingKeysOf(who: Ctx): string[] {
    return reminders
      .list(who, { status: 'pending', limit: 100 })
      .items.map((item) => `${item.entityType ?? ''}:${item.entityId ?? ''}`)
      .sort();
  }

  function pendingKeys(): string[] {
    return pendingKeysOf(ctx);
  }

  it('o horizonte cria as pendentes e fechar, desligar, editar e apagar limpam', () => {
    const space = casa();
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);

    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      dueDay: addDays(today, 3),
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: addDays(today, 4),
    });
    refreshReminderHorizon(core, ctx);
    expect(pendingKeys()).toEqual(
      [`project:${project.id}`, `project_milestone:${milestone.id}`].sort(),
    );

    // Concluir o projeto tira o aviso do prazo **e** dos marcos: fechado não avisa (I5).
    projects.update(ctx, project.id, project.revision, {
      statusId: statusIdOf(space.id, 'Concluído'),
    });
    expect(pendingKeys()).toEqual([]);

    // Apagar o marco tira só o aviso dele; o prazo do projeto continua.
    const partial = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Parcial',
      dueDay: addDays(today, 3),
    });
    const partialMilestone = projects.addMilestone(ctx, partial.id, {
      title: 'Telhado',
      day: addDays(today, 4),
    });
    refreshReminderHorizon(core, ctx);
    expect(pendingKeys()).toHaveLength(2);
    projects.removeMilestone(ctx, partial.id, partialMilestone.id);
    expect(pendingKeys()).toEqual([`project:${partial.id}`]);
    projects.remove(ctx, partial.id);
    expect(pendingKeys()).toEqual([]);

    // Desligar `remindEnabled` limpa prazo e marcos, e o horizonte não recria.
    const quiet = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Obra',
      dueDay: addDays(today, 3),
    });
    projects.addMilestone(ctx, quiet.id, { title: 'Pintura', day: addDays(today, 4) });
    refreshReminderHorizon(core, ctx);
    expect(pendingKeys()).toHaveLength(2);
    projects.update(ctx, quiet.id, quiet.revision, { remindEnabled: false });
    expect(pendingKeys()).toEqual([]);
    refreshReminderHorizon(core, ctx);
    expect(pendingKeys()).toEqual([]);

    // Editar o dia do marco limpa a pendente; o horizonte recria na data nova.
    const moving = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Mudança',
      dueDay: addDays(today, 3),
    });
    const movingMilestone = projects.addMilestone(ctx, moving.id, {
      title: 'Caixas',
      day: addDays(today, 4),
    });
    refreshReminderHorizon(core, ctx);
    const before = reminders.list(ctx, { status: 'pending', limit: 100 }).items;
    const oldDue = before.find((item) => item.entityId === movingMilestone.id)?.dueAt;
    projects.updateMilestone(ctx, moving.id, movingMilestone.id, movingMilestone.revision, {
      day: addDays(today, 6),
    });
    expect(pendingKeys()).not.toContain(`project_milestone:${movingMilestone.id}`);
    refreshReminderHorizon(core, ctx);
    const after = reminders.list(ctx, { status: 'pending', limit: 100 }).items;
    const newDue = after.find((item) => item.entityId === movingMilestone.id)?.dueAt;
    expect(newDue).toBeTypeOf('number');
    expect(newDue).not.toBe(oldDue);

    // Apagar o projeto limpa prazo e marcos de uma vez.
    projects.remove(ctx, moving.id);
    expect(pendingKeys()).toEqual([]);
  });

  it('apagar o projeto limpa o aviso pendente dos outros membros (SEG-6-06)', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'editor');
    const mariaCtx = ctxOf(maria);
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);

    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma confidencial',
      dueDay: addDays(today, 3),
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: addDays(today, 4),
    });
    refreshReminderHorizon(core, mariaCtx);
    expect(pendingKeysOf(mariaCtx)).toEqual(
      [`project:${project.id}`, `project_milestone:${milestone.id}`].sort(),
    );

    projects.remove(ctx, project.id);
    expect(pendingKeysOf(mariaCtx)).toEqual([]);
  });

  it('fechar o projeto e apagar o marco limpam o aviso dos outros membros (SEG-6-06)', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'editor');
    const mariaCtx = ctxOf(maria);
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);

    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      dueDay: addDays(today, 3),
    });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Telhado',
      day: addDays(today, 4),
    });
    refreshReminderHorizon(core, mariaCtx);
    expect(pendingKeysOf(mariaCtx)).toEqual(
      [`project:${project.id}`, `project_milestone:${milestone.id}`].sort(),
    );

    projects.removeMilestone(ctx, project.id, milestone.id);
    expect(pendingKeysOf(mariaCtx)).toEqual([`project:${project.id}`]);

    projects.update(ctx, project.id, projects.get(ctx, project.id).revision, {
      statusId: statusIdOf(space.id, 'Concluído'),
    });
    expect(pendingKeysOf(mariaCtx)).toEqual([]);
  });

  it('remover o membro limpa o sino dele nos projetos da cúpula (SEG-6-06)', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'editor');
    const mariaCtx = ctxOf(maria);
    const today = formatDay(env.clock.now(), DEFAULT_TIME_ZONE);

    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma reservada',
      dueDay: addDays(today, 3),
    });
    projects.addMilestone(ctx, project.id, { title: 'Demolição', day: addDays(today, 4) });
    refreshReminderHorizon(core, mariaCtx);
    expect(pendingKeysOf(mariaCtx)).toHaveLength(2);

    cupolas.removeMember(ctx, space.id, maria);
    expect(pendingKeysOf(mariaCtx)).toEqual([]);
  });
  it('devolve o projeto para o status padrão quando o status do retrato foi apagado', () => {
    const space = casa();
    const active = statusIdOf(space.id, 'Em andamento');
    const project = projects.create(ctx, {
      cupolaId: space.id,
      name: 'Reforma',
      statusId: active,
    });
    projects.remove(ctx, project.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.at(0);
    statuses.remove(ctx, active);

    activity.undo(ctx, entry?.id ?? '');

    expect(projects.get(ctx, project.id)).toMatchObject({
      status: { name: 'Ideia', kind: 'not_started' },
      closedAt: null,
    });
  });
});

describe('o desfazer revalida o papel do ator (SEG-6-05)', () => {
  it('membro removido não desfaz o marco que apagou', () => {
    const space = casa();
    const maria = syntheticUser('Maria');
    cupolas.addMember(ctx, space.id, maria, 'editor');
    const mariaCtx = ctxOf(maria);
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const milestoneId = seedMilestone(project.id, 'Demolição', '2027-02-10');
    const task = seedTask({ projectId: project.id, milestoneId });

    projects.removeMilestone(mariaCtx, project.id, milestoneId);
    const entry = activity
      .list(mariaCtx, {
        limit: 20,
        entityType: 'project_milestone_delete',
        entityId: milestoneId,
      })
      .items.at(0);
    cupolas.removeMember(ctx, space.id, maria);

    expect(() => activity.undo(mariaCtx, entry?.id ?? '')).toThrow(ConflictError);
    expect(projects.get(ctx, project.id).milestones).toEqual([]);
    expect(taskLinks(task)).toMatchObject({ projectId: project.id, milestoneId: null });
  });

  it('não reata a tarefa que foi para um projeto de outra cúpula', () => {
    const space = casa();
    const other = cupolas.create(ctx, { name: 'Trabalho' });
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const task = seedTask({ projectId: project.id });

    projects.remove(ctx, project.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.at(0);

    const sibling = projects.create(ctx, { cupolaId: other.id, name: 'Pintura' });
    tasksService.update(ctx, task, {
      baseRevision: tasksService.get(ctx, task).revision,
      projectId: sibling.id,
    });

    expect(() => activity.undo(ctx, entry?.id ?? '')).toThrow(ConflictError);
    expect(tasksService.get(ctx, task).projectId).toBe(sibling.id);
    expect(() => projects.get(ctx, project.id)).toThrow(NotFoundError);
  });

  it('não devolve o projeto para uma cúpula já apagada', () => {
    const space = casa();
    const project = projects.create(ctx, { cupolaId: space.id, name: 'Reforma' });
    const pageId = seedPage(ctx.userId);
    projects.update(ctx, project.id, project.revision, { pageId });

    projects.remove(ctx, project.id);
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_delete', entityId: project.id })
      .items.at(0);
    cupolas.remove(ctx, space.id);

    expect(() => activity.undo(ctx, entry?.id ?? '')).toThrow(ConflictError);
    expect(() => projects.get(ctx, project.id)).toThrow(NotFoundError);
    expect(pageRow(pageId)).toEqual({ cupolaId: null, parentId: null });
  });
});
