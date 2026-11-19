import path from 'node:path';
import { and, asc, eq, isNull } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  newId,
  cupolaMembers,
  lifeAreas,
  pages,
  projectMemberAreas,
  projectMilestones,
  projectStatuses,
  projects,
  tasks,
  users,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import type { ActivityService } from './activity.ts';
import { createCupolasService } from './cupolas.ts';
import type { CupolasService } from './cupolas.ts';
import { createTasksService } from './tasks.ts';
import type { TasksService } from './tasks.ts';

/**
 * Cúpulas (contrato da fase 6, seções 2.1, 2.4, 4.2 e 6.2): cúpula pessoal idempotente, CRUD
 * com revisão otimista, membros e papéis, cúpula pessoal sem membro, cúpula com projeto que
 * não apaga e a remoção de membro que move as tarefas dele para "Avulsas", apaga as áreas
 * dele, **mantém a nota na cúpula** e tira o acesso.
 *
 * Projeto e tarefa são semeados direto pelo banco porque `ProjectsService` é da pista B3.
 * O usuário sintético vive no mesmo banco, sem sessão de navegador (2.1 e 6.7).
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let cupolas: CupolasService;
let activity: ActivityService;
let tasksService: TasksService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-cupolas-teste')),
    filesKey: Buffer.alloc(32, 51),
    dbKey: Buffer.alloc(32, 52),
    logger: silentLogger,
    now: env.clock.now,
  });
  cupolas = createCupolasService(core);
  activity = createActivityService(core);
  tasksService = createTasksService(core);
});

afterEach(() => {
  handle.close();
  cleanup();
});

/** Usuário sintético no mesmo banco: sem sessão, só a linha de `users` (2.1). */
function syntheticUser(displayName: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return id;
}

function ctxOf(userId: string): Ctx {
  return userCtx(userId, 'req-teste', env.clock.now);
}

/**
 * Status da cúpula lidos direto do banco: `ProjectStatusesService` é da pista B3, e a
 * semeadura dos seis status é observada por aqui só neste teste.
 */
function statusNames(cupolaId: string): string[] {
  return handle.db
    .select({ name: projectStatuses.name })
    .from(projectStatuses)
    .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
    .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
    .all()
    .map((row) => row.name);
}

/**
 * Projeto semeado direto no banco: o `ProjectsService` é da pista B3. O status vem da
 * própria cúpula, como a FK exige.
 */
function seedProject(cupolaId: string, userId: string, name = 'Reforma'): string {
  const status = handle.db
    .select({ id: projectStatuses.id })
    .from(projectStatuses)
    .where(
      and(
        eq(projectStatuses.cupolaId, cupolaId),
        eq(projectStatuses.kind, 'not_started'),
        isNull(projectStatuses.deletedAt),
      ),
    )
    .orderBy(asc(projectStatuses.position))
    .get();
  if (status === undefined) {
    throw new Error('faltou o status padrão da cúpula');
  }
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projects)
    .values({
      id,
      userId,
      cupolaId,
      statusId: status.id,
      name,
      palette: 'blue',
      priority: 'none',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

/** Marco semeado direto: `ProjectsService` é de B3; a FK exige o mesmo projeto. */
function seedMilestone(projectId: string, userId: string, day = '2027-02-10'): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(projectMilestones)
    .values({
      id,
      userId,
      projectId,
      title: 'Demolição',
      day,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedTask(options: {
  userId: string;
  projectId?: string;
  milestoneId?: string;
  title?: string;
}): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(tasks)
    .values({
      id,
      userId: options.userId,
      title: options.title ?? 'Comprar tinta',
      projectId: options.projectId ?? null,
      milestoneId: options.milestoneId ?? null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

function seedLifeArea(userId: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(lifeAreas)
    .values({ id, userId, name: 'Casa', createdAt: now, updatedAt: now })
    .run();
  return id;
}

function seedArea(options: { userId: string; projectId: string; lifeAreaId: string }): void {
  const now = env.clock.now();
  handle.db
    .insert(projectMemberAreas)
    .values({
      id: newId(),
      userId: options.userId,
      projectId: options.projectId,
      lifeAreaId: options.lifeAreaId,
      createdAt: now,
      updatedAt: now,
    })
    .run();
}

/** Nota de cúpula semeada direto: o vínculo é `PATCH /projects/:id { pageId }` (B3, 2.2). */
function seedPage(userId: string, cupolaId: string): string {
  const id = newId();
  const now = env.clock.now();
  handle.db
    .insert(pages)
    .values({
      id,
      userId,
      cupolaId,
      title: 'Nota da reforma',
      titleKey: 'nota-da-reforma',
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return id;
}

/**
 * Leituras diretas de linha alheia: não há método público nesta pista para a área do membro
 * nem para a nota da cúpula (`ProjectsService` e `resolvePageAccess` são de B3 e B4), então o
 * teste observa o estado gravado aqui.
 */
function areaRows(projectId: string, userId: string): string[] {
  return handle.db
    .select({ lifeAreaId: projectMemberAreas.lifeAreaId })
    .from(projectMemberAreas)
    .where(
      and(
        eq(projectMemberAreas.projectId, projectId),
        eq(projectMemberAreas.userId, userId),
        isNull(projectMemberAreas.deletedAt),
      ),
    )
    .all()
    .map((row) => row.lifeAreaId)
    .filter((id): id is string => id !== null);
}

function pageCupola(pageId: string): string | null {
  const row = handle.db
    .select({ cupolaId: pages.cupolaId })
    .from(pages)
    .where(eq(pages.id, pageId))
    .get();
  return row?.cupolaId ?? null;
}

function projectPage(projectId: string): string | null {
  const row = handle.db
    .select({ pageId: projects.pageId })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();
  return row?.pageId ?? null;
}

function taskMilestone(taskId: string): string | null {
  const row = handle.db
    .select({ milestoneId: tasks.milestoneId })
    .from(tasks)
    .where(eq(tasks.id, taskId))
    .get();
  return row?.milestoneId ?? null;
}

/** Id do vínculo de membro: `CupolaMember` não expõe o id da linha (o contrato não pede). */
function membershipOf(cupolaId: string, userId: string): string | null {
  const row = handle.db
    .select({ id: cupolaMembers.id })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  return row?.id ?? null;
}

describe('cúpula pessoal (2.1)', () => {
  it('ensurePersonal é idempotente e vale por pessoa', () => {
    const first = cupolas.ensurePersonal(ctx);
    const again = cupolas.ensurePersonal(ctx);

    expect(first.id).toBe(again.id);
    expect(first).toMatchObject({
      name: 'Pessoal',
      isPersonal: true,
      role: 'owner',
      memberCount: 1,
    });
    expect(cupolas.list(ctx).items.map((item) => item.id)).toEqual([first.id]);

    const otherId = syntheticUser('Outra pessoa');
    const other = cupolas.ensurePersonal(ctxOf(otherId));
    const otherAgain = cupolas.ensurePersonal(ctxOf(otherId));

    expect(other.id).toBe(otherAgain.id);
    expect(other.id).not.toBe(first.id);
    expect(cupolas.list(ctxOf(otherId)).items.map((item) => item.id)).toEqual([other.id]);
    expect(cupolas.list(ctx).items.map((item) => item.id)).toEqual([first.id]);
  });
});

describe('criar, listar, renomear e apagar (4.2 e 5.1)', () => {
  it('cria com os seis status, renomeia com revisão e apaga com desfazer', () => {
    const personal = cupolas.ensurePersonal(ctx);
    const casa = cupolas.create(ctx, { name: 'Casa' });

    expect(casa).toMatchObject({
      name: 'Casa',
      isPersonal: false,
      role: 'owner',
      memberCount: 1,
      projectCount: 0,
    });
    expect(cupolas.list(ctx).items.map((item) => item.name)).toEqual(['Pessoal', 'Casa']);
    // `create` já cria os seis status padrão da 2.3, na ordem do contrato.
    expect(statusNames(casa.id)).toEqual([
      'Ideia',
      'Planejado',
      'Em andamento',
      'Pausado',
      'Concluído',
      'Cancelado',
    ]);

    const renamed = cupolas.rename(ctx, casa.id, casa.revision, '  Família  ');
    expect(renamed).toMatchObject({ name: 'Família', revision: casa.revision + 1 });
    expect(() => cupolas.rename(ctx, casa.id, casa.revision, 'Outra')).toThrow(ConflictError);
    expect(cupolas.rename(ctx, personal.id, personal.revision, 'Meu espaço').name).toBe(
      'Meu espaço',
    );

    cupolas.remove(ctx, renamed.id);
    expect(cupolas.list(ctx).items.map((item) => item.id)).toEqual([personal.id]);
    expect(() => cupolas.get(ctx, renamed.id)).toThrow(NotFoundError);

    // O desfazer devolve a cúpula, os membros e os status na mesma transação (3.4).
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'cupola_delete', entityId: renamed.id })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');
    expect(cupolas.get(ctx, renamed.id)).toMatchObject({ name: 'Família', role: 'owner' });
    expect(statusNames(renamed.id)).toHaveLength(6);
  });

  it('recusa apagar a cúpula pessoal', () => {
    const personal = cupolas.ensurePersonal(ctx);
    expect(() => {
      cupolas.remove(ctx, personal.id);
    }).toThrow(ConflictError);
  });
});

describe('membros e papéis (2.1 e 6.7)', () => {
  it('dono adiciona, promove e o papel decide leitura e escrita', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const maria = syntheticUser('Maria');
    const mariaCtx = ctxOf(maria);
    const strangerCtx = ctxOf(syntheticUser('Estranho'));

    // Não-membro não vê a cúpula em lugar nenhum (404, nunca 403).
    expect(cupolas.list(mariaCtx).items).toEqual([]);
    expect(() => cupolas.get(mariaCtx, casa.id)).toThrow(NotFoundError);
    expect(() => cupolas.members(mariaCtx, casa.id)).toThrow(NotFoundError);

    const member = cupolas.addMember(ctx, casa.id, maria, 'viewer');
    expect(member).toMatchObject({
      userId: maria,
      displayName: 'Maria',
      role: 'viewer',
      revision: 1,
    });
    expect(cupolas.members(ctx, casa.id).items.map((item) => item.role)).toEqual([
      'owner',
      'viewer',
    ]);
    expect(cupolas.get(mariaCtx, casa.id)).toMatchObject({ role: 'viewer', memberCount: 2 });
    expect(cupolas.list(mariaCtx).items).toMatchObject([{ id: casa.id, role: 'viewer' }]);
    expect(() => cupolas.addMember(ctx, casa.id, maria, 'editor')).toThrow(ConflictError);

    // `viewer` lê e recebe 403 em qualquer escrita de cúpula ou de membro.
    expect(() => cupolas.rename(mariaCtx, casa.id, casa.revision, 'Nossa casa')).toThrow(
      ForbiddenError,
    );
    expect(() => {
      cupolas.remove(mariaCtx, casa.id);
    }).toThrow(ForbiddenError);
    expect(() => cupolas.setRole(mariaCtx, casa.id, maria, 'editor', member.revision)).toThrow(
      ForbiddenError,
    );

    // O dono promove; revisão velha responde 409.
    const editor = cupolas.setRole(ctx, casa.id, maria, 'editor', member.revision);
    expect(editor).toMatchObject({ role: 'editor', revision: member.revision + 1 });
    expect(() => cupolas.setRole(ctx, casa.id, maria, 'viewer', member.revision)).toThrow(
      ConflictError,
    );
    expect(cupolas.get(mariaCtx, casa.id).role).toBe('editor');

    // `editor` continua sem apagar cúpula nem mexer em membros.
    expect(() => {
      cupolas.remove(mariaCtx, casa.id);
    }).toThrow(ForbiddenError);

    // O dono nunca é rebaixado nem removido, e ninguém vira segundo dono.
    const owner = cupolas.members(ctx, casa.id).items.find((item) => item.role === 'owner');
    expect(() => cupolas.setRole(ctx, casa.id, ctx.userId, 'editor', owner?.revision ?? 0)).toThrow(
      ConflictError,
    );
    expect(() => cupolas.setRole(ctx, casa.id, maria, 'owner', editor.revision)).toThrow(
      ConflictError,
    );

    // Nem id de cúpula alheia confirma existência (404 em toda escrita).
    expect(() => cupolas.rename(strangerCtx, casa.id, casa.revision, 'Alheia')).toThrow(
      NotFoundError,
    );
    expect(() => cupolas.setRole(strangerCtx, casa.id, maria, 'viewer', editor.revision)).toThrow(
      NotFoundError,
    );
    expect(() => cupolas.addMember(strangerCtx, casa.id, strangerCtx.userId, 'viewer')).toThrow(
      NotFoundError,
    );
  });
});

describe('cúpula pessoal é privada (2.1)', () => {
  it('não aceita membro, não muda de papel e não pode ser apagada', () => {
    const personal = cupolas.ensurePersonal(ctx);
    const maria = syntheticUser('Maria');

    expect(() => cupolas.addMember(ctx, personal.id, maria, 'viewer')).toThrow(ConflictError);
    expect(() =>
      cupolas.setRole(ctx, personal.id, ctx.userId, 'editor', personal.revision),
    ).toThrow(ConflictError);
    expect(() => {
      cupolas.removeMember(ctx, personal.id, ctx.userId);
    }).toThrow(ConflictError);
    expect(() => {
      cupolas.remove(ctx, personal.id);
    }).toThrow(ConflictError);
    expect(cupolas.members(ctx, personal.id).items).toMatchObject([
      { userId: ctx.userId, role: 'owner' },
    ]);
    // E continua invisível para quem não é o dono (404).
    expect(() => cupolas.get(ctxOf(maria), personal.id)).toThrow(NotFoundError);
    expect(() => cupolas.members(ctxOf(maria), personal.id)).toThrow(NotFoundError);
  });
});

describe('cúpula com projeto vivo não apaga (2.1)', () => {
  it('recusa enquanto houver projeto e libera quando não houver mais', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const projectId = seedProject(casa.id, ctx.userId);

    expect(cupolas.get(ctx, casa.id).projectCount).toBe(1);
    expect(() => {
      cupolas.remove(ctx, casa.id);
    }).toThrow(ConflictError);
    expect(cupolas.get(ctx, casa.id).id).toBe(casa.id);

    handle.db
      .update(projects)
      .set({ deletedAt: env.clock.now() })
      .where(eq(projects.id, projectId))
      .run();
    expect(cupolas.get(ctx, casa.id).projectCount).toBe(0);
    cupolas.remove(ctx, casa.id);
    expect(() => cupolas.get(ctx, casa.id)).toThrow(NotFoundError);
  });
});

describe('remover membro (2.4 e 6.7)', () => {
  it('move as tarefas dele para Avulsas, apaga as áreas, mantém a nota e tira o acesso', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const maria = syntheticUser('Maria');
    const mariaCtx = ctxOf(maria);
    cupolas.addMember(ctx, casa.id, maria, 'editor');
    const membershipId = membershipOf(casa.id, maria);
    if (membershipId === null) {
      throw new Error('faltou o membro sintético');
    }

    const projectId = seedProject(casa.id, ctx.userId);
    const milestoneId = seedMilestone(projectId, ctx.userId);
    const pageId = seedPage(ctx.userId, casa.id);
    handle.db.update(projects).set({ pageId }).where(eq(projects.id, projectId)).run();
    const mariaTask = seedTask({ userId: maria, projectId, milestoneId });
    const ownerTask = seedTask({ userId: ctx.userId, projectId });
    const areaId = seedLifeArea(maria);
    seedArea({ userId: maria, projectId, lifeAreaId: areaId });

    // Só o dono remove, e nunca o próprio dono.
    expect(() => {
      cupolas.removeMember(mariaCtx, casa.id, ctx.userId);
    }).toThrow(ForbiddenError);
    expect(() => {
      cupolas.removeMember(ctx, casa.id, ctx.userId);
    }).toThrow(ConflictError);
    expect(() => {
      cupolas.removeMember(ctxOf(syntheticUser('Estranho')), casa.id, maria);
    }).toThrow(NotFoundError);

    cupolas.removeMember(ctx, casa.id, maria);

    // A tarefa dela volta para "Avulsas" (projeto e marco nulos), sem ser apagada. O
    // `milestoneId` só entra na saída do serviço de tarefas na pista B5; aqui o vínculo é
    // observado na linha, e o projeto pela interface pública.
    expect(tasksService.get(mariaCtx, mariaTask).projectId).toBeNull();
    expect(taskMilestone(mariaTask)).toBeNull();
    // A tarefa do dono não é tocada.
    expect(tasksService.get(ctx, ownerTask).projectId).toBe(projectId);
    expect(taskMilestone(ownerTask)).toBeNull();
    // A área dela some; a nota do projeto continua na cúpula.
    expect(areaRows(projectId, maria)).toEqual([]);
    expect(pageCupola(pageId)).toBe(casa.id);
    expect(projectPage(projectId)).toBe(pageId);
    // E o removido perde o acesso à cúpula e aos projetos (404).
    expect(() => cupolas.get(mariaCtx, casa.id)).toThrow(NotFoundError);
    expect(() => cupolas.members(mariaCtx, casa.id)).toThrow(NotFoundError);
    expect(cupolas.list(mariaCtx).items).toEqual([]);
    expect(cupolas.get(ctx, casa.id).memberCount).toBe(1);

    // O desfazer devolve tarefas, áreas e acesso, sem tirar a nota da cúpula.
    const entry = activity
      .list(ctx, { limit: 20, entityType: 'cupola_member_remove', entityId: membershipId })
      .items.at(0);
    activity.undo(ctx, entry?.id ?? '');

    expect(cupolas.get(mariaCtx, casa.id)).toMatchObject({ role: 'editor', memberCount: 2 });
    expect(tasksService.get(mariaCtx, mariaTask).projectId).toBe(projectId);
    expect(taskMilestone(mariaTask)).toBe(milestoneId);
    expect(areaRows(projectId, maria)).toEqual([areaId]);
    expect(pageCupola(pageId)).toBe(casa.id);
    expect(projectPage(projectId)).toBe(pageId);
  });
});
