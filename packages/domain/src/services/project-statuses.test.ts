import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { newId, users } from '@cupula/db';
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
import { createProjectsService } from './projects.ts';
import { createProjectStatusesService } from './project-statuses.ts';
import type { ProjectStatusesService } from './project-statuses.ts';
import { createRemindersService } from './reminders.ts';

/**
 * Status por cúpula (contrato da fase 6, seções 2.3, 4.3 e 6.2).
 *
 * O tipo é fixo e a ordem manda no quadro; renomear e recolorir não mudam o tipo. Apagar o
 * último status é recusado, e apagar um status com projeto exige `moveTo` da mesma cúpula
 * (esse caso, com o `closed_at` recalculado, vive em `projects.test.ts`, onde o projeto é
 * observado pelo serviço).
 */

let env: OpenVault;
let handle: DatabaseHandle;
let core: Core;
let ctx: Ctx;
let cupolas: CupolasService;
let statuses: ProjectStatusesService;
let activity: ActivityService;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-status-teste')),
    filesKey: Buffer.alloc(32, 61),
    dbKey: Buffer.alloc(32, 62),
    logger: silentLogger,
    now: env.clock.now,
  });
  cupolas = createCupolasService(core);
  statuses = createProjectStatusesService(core);
  activity = createActivityService(core);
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

describe('status por tipo e por ordem (2.3)', () => {
  it('lista os seis status padrão na ordem e com o tipo fixo', () => {
    const personal = cupolas.ensurePersonal(ctx);

    const list = statuses.list(ctx).items;
    expect(list.map((status) => [status.name, status.kind])).toEqual([
      ['Ideia', 'not_started'],
      ['Planejado', 'not_started'],
      ['Em andamento', 'active'],
      ['Pausado', 'paused'],
      ['Concluído', 'done'],
      ['Cancelado', 'cancelled'],
    ]);
    expect(list.map((status) => status.position)).toEqual([0, 1, 2, 3, 4, 5]);
    expect(list.every((status) => status.cupolaId === personal.id)).toBe(true);
    // Sem `cupolaId` a lista é a da cúpula pessoal (5.3).
    expect(statuses.list(ctx, personal.id).items).toEqual(list);
  });

  it('devolve o status pelo id e responde 404 para id inexistente ou fora do acesso', () => {
    const personal = cupolas.ensurePersonal(ctx);
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const fromCasa = statuses.list(ctx, casa.id).items[2];
    if (fromCasa === undefined) {
      throw new Error('faltou o status da cúpula');
    }

    // O id basta: a cúpula vem da própria linha, sem varrer a lista de cúpulas (5.2).
    expect(statuses.get(ctx, fromCasa.id)).toEqual(fromCasa);
    expect(statuses.get(ctx, fromCasa.id).cupolaId).toBe(casa.id);
    expect(() => statuses.get(ctx, personal.id)).toThrow(NotFoundError);

    // Estranho (sem papel) recebe 404, nunca confirma a existência (6.2).
    expect(() => statuses.get(ctxOf(syntheticUser('Estranho')), fromCasa.id)).toThrow(
      NotFoundError,
    );
  });

  it('cria, renomeia e recolore sem mudar o tipo, com revisão otimista', () => {
    cupolas.create(ctx, { name: 'Casa' });

    const created = statuses.create(ctx, {
      name: '  Em revisão  ',
      kind: 'active',
      palette: 'teal',
    });
    expect(created).toMatchObject({
      name: 'Em revisão',
      kind: 'active',
      palette: 'teal',
      position: 6,
      revision: 1,
    });
    expect(statuses.list(ctx).items.map((status) => status.name)).toContain('Em revisão');

    const updated = statuses.update(ctx, created.id, created.revision, {
      name: 'Aprovando',
      palette: 'magenta',
    });
    expect(updated).toMatchObject({
      id: created.id,
      name: 'Aprovando',
      kind: 'active',
      palette: 'magenta',
      position: 6,
      revision: created.revision + 1,
    });
    expect(() => statuses.update(ctx, created.id, created.revision, { name: 'Outra' })).toThrow(
      ConflictError,
    );
    // O nome é único na cúpula sem diferenciar maiúsculas.
    expect(() => statuses.create(ctx, { name: 'ideia', kind: 'active', palette: 'blue' })).toThrow(
      ConflictError,
    );
  });

  it('reordena numa escrita só e o desfazer devolve a ordem inteira', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const before = statuses.list(ctx, casa.id).items;
    const ids = before.map((status) => status.id);
    const reversed = [...ids].reverse();

    const reordered = statuses.reorder(ctx, casa.id, reversed);
    expect(reordered.items.map((status) => status.id)).toEqual(reversed);
    expect(reordered.items.map((status) => status.position)).toEqual([0, 1, 2, 3, 4, 5]);

    const entry = activity
      .list(ctx, { limit: 20, entityType: 'project_status_order', entityId: casa.id })
      .items.at(0);
    expect(entry).toMatchObject({ action: 'update', undoable: true });
    activity.undo(ctx, entry?.id ?? '');
    expect(statuses.list(ctx, casa.id).items.map((status) => status.id)).toEqual(ids);
  });

  it('recusa apagar o último status', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const items = statuses.list(ctx, casa.id).items;
    for (const status of items.slice(0, -1)) {
      statuses.remove(ctx, status.id);
    }
    const last = statuses.list(ctx, casa.id).items;
    expect(last).toHaveLength(1);
    expect(() => {
      statuses.remove(ctx, last[0]?.id ?? '');
    }).toThrow(ConflictError);
  });
});

describe('papéis do status (6.2)', () => {
  it('viewer lê; editor edita, mas não apaga; owner faz tudo; estranho recebe 404', () => {
    const casa = cupolas.create(ctx, { name: 'Casa' });
    const maria = syntheticUser('Maria');
    const joao = syntheticUser('João');
    const mariaCtx = ctxOf(maria);
    const joaoCtx = ctxOf(joao);
    cupolas.addMember(ctx, casa.id, maria, 'viewer');
    const editorMembership = cupolas.addMember(ctx, casa.id, joao, 'editor');

    const created = statuses.create(ctx, {
      cupolaId: casa.id,
      name: 'Bloqueado',
      kind: 'paused',
      palette: 'red',
    });

    // `viewer` lê e recebe 403 em qualquer escrita de status.
    expect(statuses.list(mariaCtx, casa.id).items).toHaveLength(7);
    expect(() =>
      statuses.create(mariaCtx, {
        cupolaId: casa.id,
        name: 'Novo',
        kind: 'active',
        palette: 'blue',
      }),
    ).toThrow(ForbiddenError);
    expect(() =>
      statuses.update(mariaCtx, created.id, created.revision, { name: 'Outro' }),
    ).toThrow(ForbiddenError);
    expect(() => {
      statuses.remove(mariaCtx, created.id);
    }).toThrow(ForbiddenError);

    // `editor` edita e reordena, mas apagar status é do dono.
    expect(
      statuses.update(joaoCtx, created.id, created.revision, { palette: 'amber' }),
    ).toMatchObject({ palette: 'amber', revision: created.revision + 1 });
    const ids = statuses.list(joaoCtx, casa.id).items.map((status) => status.id);
    expect(() => statuses.reorder(joaoCtx, casa.id, ids)).not.toThrow();
    expect(() => {
      statuses.remove(joaoCtx, created.id);
    }).toThrow(ForbiddenError);
    expect(editorMembership.role).toBe('editor');

    // O dono apaga.
    statuses.remove(ctx, created.id);
    expect(statuses.list(ctx, casa.id).items.map((status) => status.id)).not.toContain(created.id);

    // Não-membro não confirma existência: 404 na leitura e na escrita.
    const strangerCtx = ctxOf(syntheticUser('Estranho'));
    expect(() => statuses.list(strangerCtx, casa.id)).toThrow(NotFoundError);
    expect(() => statuses.update(strangerCtx, created.id, 1, { name: 'X' })).toThrow(NotFoundError);
    expect(() => {
      statuses.remove(strangerCtx, created.id);
    }).toThrow(NotFoundError);
  });
});

describe('apagar status limpa os avisos dos projetos movidos (I5)', () => {
  it('move para concluído e descarta as pendentes do projeto e dos marcos', () => {
    const cupola = cupolas.create(ctx, { name: 'Casa' });
    const projects = createProjectsService(core);
    const reminders = createRemindersService(core);
    const project = projects.create(ctx, { cupolaId: cupola.id, name: 'Reforma' });
    const milestone = projects.addMilestone(ctx, project.id, {
      title: 'Demolição',
      day: '2027-02-10',
    });
    const now = env.clock.now();
    reminders.createForOccurrence(ctx, {
      title: 'Reforma',
      dueAt: now - 60_000,
      occurrenceAt: now + 86_400_000,
      entityType: 'project',
      entityId: project.id,
    });
    reminders.createForOccurrence(ctx, {
      title: 'Reforma · Demolição',
      dueAt: now - 60_000,
      occurrenceAt: now + 86_400_000,
      entityType: 'project_milestone',
      entityId: milestone.id,
    });
    const current = projects.get(ctx, project.id).status.id;
    const done = statuses.list(ctx, cupola.id).items.find((status) => status.kind === 'done');
    if (done === undefined) {
      throw new Error('faltou o status concluído');
    }

    statuses.remove(ctx, current, done.id);

    expect(reminders.list(ctx, { limit: 100, status: 'pending' }).items).toEqual([]);
  });
});
