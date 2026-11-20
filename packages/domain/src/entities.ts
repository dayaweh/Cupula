import { and, asc, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { LIMITS, NOTE_LIMITS } from '@cupula/contracts';
import type { CupolaRole } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendars,
  calendarSyncConflicts,
  cupolaMembers,
  cupolas,
  events,
  files,
  financeAccounts,
  financeBudgets,
  financeCategories,
  financeImportBatches,
  financeRecurrences,
  financeTransactions,
  goalCheckins,
  goalMilestones,
  goals,
  habitLogs,
  habits,
  lifeAreas,
  lifeWheelScores,
  links,
  noteDbRows,
  noteTemplates,
  notifications,
  pageContents,
  pageVersions,
  pages,
  projectMemberAreas,
  projectMilestones,
  projects,
  projectStatuses,
  reminders,
  routineChecks,
  routines,
  routineSteps,
  tags,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { ConflictError, ValidationError } from './errors.ts';
import { ROLE_RANK } from './projects/roles.ts';
import { closedAtFor, defaultStatusFor } from './projects/status.ts';
import { EntityRegistry, toJsonObject } from './registry.ts';
import type { EntityDefinition, EntityTable, SearchDoc, UndoHandler } from './registry.ts';
import { lifeAreaOrderUndo } from './services/life-areas.ts';

function text(value: unknown): string {
  return typeof value === 'string' ? value : '';
}

/**
 * Documento de busca da página (contrato da fase 1, seções 2.13 e 3.4): título mais o texto
 * plano derivado do documento, que mora em `page_contents`. Por isso o `searchDoc` recebe o
 * banco: a linha de `pages` sozinha não tem o corpo da nota.
 */
function pageSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const pageId = row.id;
  const userId = row.userId;
  if (typeof pageId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  // A leitura também é escopada por dono (SEG-1-08): `page_id` sozinho depende de o id ser
  // único no banco inteiro. Numa base mesclada, o filtro impede indexar conteúdo alheio.
  const content = db
    .select({ body: pageContents.contentText })
    .from(pageContents)
    .where(
      and(
        eq(pageContents.userId, userId),
        eq(pageContents.pageId, pageId),
        isNull(pageContents.deletedAt),
      ),
    )
    .get();
  return {
    title: text(row.title),
    body: (content?.body ?? '').slice(0, NOTE_LIMITS.indexedTextLength),
  };
}

/** Metadados da página. O conteúdo não entra no retrato do `activity_log` (seção 2.1). */
export const pageEntity: EntityDefinition = {
  type: 'page',
  table: pages,
  linkable: true,
  undoable: true,
  searchDoc: pageSearchDoc,
};

/** Modelo próprio do usuário. Os sete embutidos vivem em código e não são entidade. */
export const noteTemplateEntity: EntityDefinition = {
  type: 'note_template',
  table: noteTemplates,
  linkable: false,
  undoable: true,
  // O documento do modelo não entra no histórico (SEG-1-01).
  contentColumns: ['contentJson'],
};

/**
 * Retrato de conteúdo de uma página. Nasce sem desfazer nesta fase: o caminho de volta é a
 * própria versão, e o registro existe para que `entity_type` desconhecido continue sendo erro.
 */
export const pageVersionEntity: EntityDefinition = {
  type: 'page_version',
  table: pageVersions,
  linkable: false,
  undoable: false,
};

/** Linha de bloco `databaseBlock`; também sem desfazer nesta fase (seção 3.4). */
export const noteDbRowEntity: EntityDefinition = {
  type: 'note_db_row',
  table: noteDbRows,
  linkable: false,
  undoable: false,
};

/** Junta as partes não vazias do documento de busca e aplica o teto de `LIMITS.body`. */
function searchBody(parts: readonly string[]): string {
  return parts
    .filter((part) => part !== '')
    .join('\n')
    .slice(0, LIMITS.body);
}

/**
 * Documento de busca do evento (contrato da fase 2, seções 3.4 e 3.5): título, local e
 * descrição da série. O texto de uma exceção não entra — só a série é indexada.
 */
function eventSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.location), text(row.description)]),
  };
}

/** Documento de busca da tarefa (3.5): título mais as notas. Subtarefa cai aqui naturalmente. */
function taskSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.notes)]),
  };
}

/**
 * Documento de busca da rotina (3.4 e 3.5): título mais o texto dos passos, que moram em
 * `routine_steps` e por isso precisam do banco — o mesmo motivo do caso de `page`.
 */
function routineSearchDoc(row: JsonObject, db: CupulaDatabase): SearchDoc | null {
  const routineId = row.id;
  const userId = row.userId;
  if (typeof routineId !== 'string' || typeof userId !== 'string') {
    return null;
  }
  // Escopado por dono também na leitura (SEG-1-08), como o documento da página.
  const steps = db
    .select({ title: routineSteps.title })
    .from(routineSteps)
    .where(
      and(
        eq(routineSteps.userId, userId),
        eq(routineSteps.routineId, routineId),
        isNull(routineSteps.deletedAt),
      ),
    )
    .orderBy(asc(routineSteps.position), asc(routineSteps.id))
    .all();
  return {
    title: text(row.title),
    body: searchBody(steps.map((step) => text(step.title))),
  };
}

/** Calendário local (2.3). Não recebe vínculo nem busca, mas entrar e sair é desfazível. */
export const calendarEntity: EntityDefinition = {
  type: 'calendar',
  table: calendars,
  linkable: false,
  undoable: true,
};

/** Série de evento (2.1). `event_exception` fica fora do registro de propósito (3.4). */
export const eventEntity: EntityDefinition = {
  type: 'event',
  table: events,
  linkable: true,
  undoable: true,
  searchDoc: eventSearchDoc,
};

export const taskEntity: EntityDefinition = {
  type: 'task',
  table: tasks,
  linkable: true,
  undoable: true,
  searchDoc: taskSearchDoc,
};

export const routineEntity: EntityDefinition = {
  type: 'routine',
  table: routines,
  linkable: true,
  undoable: true,
  searchDoc: routineSearchDoc,
};

/** Passo e marcação vivem dentro da rotina: desfazíveis, sem vínculo nem busca. */
export const routineStepEntity: EntityDefinition = {
  type: 'routine_step',
  table: routineSteps,
  linkable: false,
  undoable: true,
};

export const routineCheckEntity: EntityDefinition = {
  type: 'routine_check',
  table: routineChecks,
  linkable: false,
  undoable: true,
};

/**
 * Entidades da integração com o Google (contrato da fase 3, seção 3.4). Elas existem para
 * que `activity_log` tenha `entity_type` conhecido e para que `core.mutate`/`core.record`
 * funcionem; nenhuma aceita vínculo, busca ou desfazer, porque a volta não é uma linha de
 * tabela — desconectar, desmarcar calendário e resolver conflito são ações da tela.
 *
 * `calendar_outbox` e `calendar_oauth_states` ficam de fora de propósito: são estado
 * interno do motor, como `jobs` e `sessions`, e escrevem por `Core.transaction`.
 */
export const calendarAccountEntity: EntityDefinition = {
  type: 'calendar_account',
  table: calendarAccounts,
  linkable: false,
  undoable: false,
};

/** Calendário remoto conhecido (escolha, cor e estado de sincronização). */
export const calendarAccountCalendarEntity: EntityDefinition = {
  type: 'calendar_account_calendar',
  table: calendarAccountCalendars,
  linkable: false,
  undoable: false,
};

/** Conflito de sincronização resolvido: só metadados, nunca valor de campo (2.6). */
export const calendarConflictEntity: EntityDefinition = {
  type: 'calendar_conflict',
  table: calendarSyncConflicts,
  linkable: false,
  undoable: false,
};

/** Série do Google com regra fora da gramática, espelhada por instância (2.8). */
export const calendarMirrorSeriesEntity: EntityDefinition = {
  type: 'calendar_mirror_series',
  table: calendarMirrorSeries,
  linkable: false,
  undoable: false,
};

/** Documento de busca do hábito (contrato da fase 4, seção 3.4): só o título. */
function habitSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.title), body: '' };
}

/** Documento de busca da meta (3.4): título mais a descrição curta. */
function goalSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.title),
    body: searchBody([text(row.description)]),
  };
}

/**
 * Entidades da fase 4 (contrato, seção 3.4). Hábito e meta aceitam vínculo, tag, lembrete
 * e desfazer; o registro diário, o check-in, o marco e a nota da Roda da Vida vivem dentro
 * do pai — por isso não recebem vínculo nem tag, mas entrar e sair é desfazível. Só hábito
 * (título) e meta (título e descrição) entram na busca.
 */
export const habitEntity: EntityDefinition = {
  type: 'habit',
  table: habits,
  linkable: true,
  undoable: true,
  searchDoc: habitSearchDoc,
};

export const habitLogEntity: EntityDefinition = {
  type: 'habit_log',
  table: habitLogs,
  linkable: false,
  undoable: true,
};

export const goalEntity: EntityDefinition = {
  type: 'goal',
  table: goals,
  linkable: true,
  undoable: true,
  searchDoc: goalSearchDoc,
};

export const goalCheckinEntity: EntityDefinition = {
  type: 'goal_checkin',
  table: goalCheckins,
  linkable: false,
  undoable: true,
};

export const goalMilestoneEntity: EntityDefinition = {
  type: 'goal_milestone',
  table: goalMilestones,
  linkable: false,
  undoable: true,
};

export const lifeWheelScoreEntity: EntityDefinition = {
  type: 'life_wheel_score',
  table: lifeWheelScores,
  linkable: false,
  undoable: true,
};

/** Documento de busca da conta (contrato da fase 5, seção 3.4): só o nome. */
function financeAccountSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.name), body: '' };
}

/** Documento de busca do lançamento (3.4): a descrição e, no corpo, a nota. */
function financeTransactionSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.description),
    body: searchBody([text(row.note)]),
  };
}

/** Documento de busca da recorrência (3.4): só a descrição do modelo do lançamento. */
function financeRecurrenceSearchDoc(row: JsonObject): SearchDoc | null {
  return { title: text(row.description), body: '' };
}

/**
 * Entidades da fase 5 (contrato, seção 3.4). Conta, lançamento e recorrência aceitam vínculo
 * (nota, tag, arquivo e lembrete) e entram na busca; categoria, orçamento e lote de importação
 * não recebem vínculo nem busca. Toda escrita de finanças é desfazível (I8).
 */
export const financeAccountEntity: EntityDefinition = {
  type: 'finance_account',
  table: financeAccounts,
  linkable: true,
  undoable: true,
  searchDoc: financeAccountSearchDoc,
};

export const financeCategoryEntity: EntityDefinition = {
  type: 'finance_category',
  table: financeCategories,
  linkable: false,
  undoable: true,
};

export const financeTransactionEntity: EntityDefinition = {
  type: 'finance_transaction',
  table: financeTransactions,
  linkable: true,
  undoable: true,
  searchDoc: financeTransactionSearchDoc,
};

export const financeRecurrenceEntity: EntityDefinition = {
  type: 'finance_recurrence',
  table: financeRecurrences,
  linkable: true,
  undoable: true,
  searchDoc: financeRecurrenceSearchDoc,
};

export const financeBudgetEntity: EntityDefinition = {
  type: 'finance_budget',
  table: financeBudgets,
  linkable: false,
  undoable: true,
};

export const financeImportBatchEntity: EntityDefinition = {
  type: 'finance_import_batch',
  table: financeImportBatches,
  linkable: false,
  undoable: true,
};

/* ------------------------------------------------------------------------------------------------
 * Fase 6 — projetos e cúpulas (contrato, seção 3.4)
 * ---------------------------------------------------------------------------------------------- */

/** Documento de busca do projeto (I8): nome e, no corpo, a descrição curta. */
function projectSearchDoc(row: JsonObject): SearchDoc | null {
  return {
    title: text(row.name),
    body: searchBody([text(row.description)]),
  };
}

/**
 * Entidades da fase 6 (3.4). Só o projeto aceita vínculo (nota, tag, arquivo e lembrete) e
 * entra na busca; status, marco, membro e área por membro vivem dentro da cúpula e do projeto,
 * mas toda escrita é desfazível (I9). A cúpula também não recebe vínculo.
 */
export const cupolaEntity: EntityDefinition = {
  type: 'cupola',
  table: cupolas,
  linkable: false,
  undoable: true,
};

export const cupolaMemberEntity: EntityDefinition = {
  type: 'cupola_member',
  table: cupolaMembers,
  linkable: false,
  undoable: true,
};

export const projectEntity: EntityDefinition = {
  type: 'project',
  table: projects,
  linkable: true,
  undoable: true,
  searchDoc: projectSearchDoc,
};

export const projectStatusEntity: EntityDefinition = {
  type: 'project_status',
  table: projectStatuses,
  linkable: false,
  undoable: true,
};

export const projectMilestoneEntity: EntityDefinition = {
  type: 'project_milestone',
  table: projectMilestones,
  linkable: false,
  undoable: true,
};

/**
 * Área da vida que cada membro associa ao projeto (2.2). `user_id` é o membro, então o
 * desfazer genérico só alcança a própria linha — que é exatamente a regra: ninguém muda a
 * área do outro.
 */
export const projectMemberAreaEntity: EntityDefinition = {
  type: 'project_member_area',
  table: projectMemberAreas,
  linkable: false,
  undoable: true,
};

/**
 * Colunas que o desfazer nunca reescreve: identidade e dono do registro não mudam. O mesmo
 * conjunto de `registry.applySnapshot`, repetido aqui porque estes retratos restauram linhas
 * de **outro** membro da cúpula (a nota, as tarefas e as áreas), fora do escopo por dono.
 */
const UNDO_IMMUTABLE_COLUMNS = new Set(['id', 'userId', 'createdAt']);

function readObject(value: unknown, message: string): JsonObject {
  if (value === null || typeof value !== 'object' || Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value as JsonObject;
}

function readObjectOrNull(value: unknown, message: string): JsonObject | null {
  return value === null || value === undefined ? null : readObject(value, message);
}

function readObjects(value: unknown, message: string): JsonObject[] {
  if (!Array.isArray(value)) {
    throw new ValidationError(message);
  }
  return value.map((item) => readObject(item, message));
}

function readRowId(row: JsonObject, message: string): string {
  if (typeof row.id !== 'string') {
    throw new ValidationError(message);
  }
  return row.id;
}

/** Valor de uma coluna de vínculo: id em texto, ou nulo. */
function readNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

/**
 * Regrava a linha inteira do retrato, pelo id. Diferente de `registry.applySnapshot`, não
 * filtra por `user_id`: a nota, as tarefas e as áreas podem pertencer a outro membro, e quem
 * manda na cúpula é o papel (2.1 e 4.5). O `updated_at` acompanha o desfazer, como no genérico.
 */
function writeRow(db: CupulaDatabase, table: EntityTable, snapshot: JsonObject, now: number): void {
  const id = readRowId(snapshot, 'Retrato sem id.');
  const assignments: SQL[] = [];
  for (const [key, column] of Object.entries(getTableColumns(table))) {
    if (UNDO_IMMUTABLE_COLUMNS.has(key) || !Object.hasOwn(snapshot, key)) {
      continue;
    }
    const value: unknown = key === 'updatedAt' ? now : snapshot[key];
    const driverValue: unknown = value === null ? null : column.mapToDriverValue(value);
    assignments.push(sql`${sql.identifier(column.name)} = ${driverValue}`);
  }
  if (assignments.length === 0) {
    return;
  }
  db.run(sql`update ${table} set ${sql.join(assignments, sql`, `)} where ${eq(table.id, id)}`);
}

/* ------------------------------------------------------------------------------------------------
 * Apagar projeto (2.2): tarefas para "Avulsas", marcos, áreas e a nota de volta a pessoal
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade da exclusão de projeto: o retrato leva tudo o que a escrita desligou. */
export const PROJECT_DELETE_TYPE = 'project_delete';

/**
 * Linha do projeto, a nota ligada, os marcos, as áreas por membro e o vínculo de cada tarefa
 * (projeto, marco e posição), exatamente o que a 3.4 manda guardar. As tarefas são lidas vivas
 * do projeto; apagar o projeto não as apaga, então quem volta são só as que existiam.
 */
function projectDeleteSnapshot(
  db: CupulaDatabase,
  _userId: string,
  projectId: string,
): JsonObject | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (project === undefined) {
    return null;
  }
  const milestones = db
    .select()
    .from(projectMilestones)
    .where(eq(projectMilestones.projectId, projectId))
    .orderBy(asc(projectMilestones.id))
    .all();
  const areas = db
    .select()
    .from(projectMemberAreas)
    .where(eq(projectMemberAreas.projectId, projectId))
    .orderBy(asc(projectMemberAreas.id))
    .all();
  const links = db
    .select({
      id: tasks.id,
      projectId: tasks.projectId,
      milestoneId: tasks.milestoneId,
      position: tasks.position,
    })
    .from(tasks)
    .where(and(eq(tasks.projectId, projectId), isNull(tasks.deletedAt)))
    .orderBy(asc(tasks.position), asc(tasks.id))
    .all();
  const note =
    project.pageId === null
      ? undefined
      : db.select().from(pages).where(eq(pages.id, project.pageId)).get();
  return {
    project: toJsonObject(project),
    note: note === undefined ? null : toJsonObject(note),
    milestones: milestones.map(toJsonObject),
    areas: areas.map(toJsonObject),
    tasks: links.map(toJsonObject),
  };
}

/**
 * Desfazer da exclusão: devolve o projeto, os marcos, as áreas, a nota na cúpula e o vínculo
 * original de cada tarefa (projeto, marco e posição). A busca do projeto é refeita no `resync`,
 * porque a restauração mexe numa linha que o `mutate` não sincroniza.
 */
export const projectDeleteUndo: UndoHandler = {
  type: PROJECT_DELETE_TYPE,
  snapshot(db, userId, entityId) {
    return projectDeleteSnapshot(db, userId, entityId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de projeto inválido.';
    const project = readObject(snapshot.project, message);
    const cupolaId = requiredString(project.cupolaId, message);
    const statusId = readNullableString(project.statusId);
    const statuses = db
      .select()
      .from(projectStatuses)
      .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
      .all();
    const liveStatus = statuses.find((row) => row.id === statusId);
    const status = liveStatus ?? defaultStatusFor(statuses);
    if (status === null) {
      throw new ValidationError(message);
    }
    writeRow(
      db,
      projects,
      liveStatus === undefined
        ? {
            ...project,
            statusId: status.id,
            closedAt: closedAtFor(status.kind, now, null),
          }
        : project,
      now,
    );
    const note = readObjectOrNull(snapshot.note, message);
    if (note !== null) {
      writeRow(db, pages, note, now);
    }
    for (const milestone of readObjects(snapshot.milestones, message)) {
      writeRow(db, projectMilestones, milestone, now);
    }
    for (const area of readObjects(snapshot.areas, message)) {
      writeRow(db, projectMemberAreas, area, now);
    }
    for (const link of readObjects(snapshot.tasks, message)) {
      db.update(tasks)
        .set({
          projectId: readNullableString(link.projectId),
          milestoneId: readNullableString(link.milestoneId),
          position: typeof link.position === 'number' ? link.position : 0,
          updatedAt: now,
        })
        .where(eq(tasks.id, readRowId(link, message)))
        .run();
    }
  },
  resync(db, userId, entityId, _snapshot, core) {
    const row = db.select().from(projects).where(eq(projects.id, entityId)).get();
    core.syncSearch(
      row?.userId ?? userId,
      'project',
      entityId,
      row === undefined ? null : toJsonObject(row),
    );
  },
};

/* ------------------------------------------------------------------------------------------------
 * Vincular e desvincular a nota (2.2 e 4.5)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade de ligar/desligar a nota: muda `projects.page_id` e a linha de `pages`. */
export const PROJECT_NOTE_TYPE = 'project_note';

/**
 * Retrato da nota: a linha do projeto (com `page_id`) e o estado de cada página envolvida
 * (cúpula, pai e revisão, como a 3.4 pede). O `entity_id` da atividade é o projeto.
 *
 * `extraPageIds` existe para o vínculo: no instante anterior à escrita, a página que vai ser
 * ligada ainda não é `project.page_id`, então o serviço diz qual é. Desvincular não precisa:
 * a página envolvida é a que o projeto aponta agora. Trocar de nota passa as duas.
 */
export function projectNoteState(
  db: CupulaDatabase,
  _userId: string,
  projectId: string,
  extraPageIds: readonly string[] = [],
): JsonObject | null {
  const project = db.select().from(projects).where(eq(projects.id, projectId)).get();
  if (project === undefined) {
    return null;
  }
  const pageIds = new Set<string>(extraPageIds);
  if (project.pageId !== null) {
    pageIds.add(project.pageId);
  }
  const notes = [...pageIds]
    .sort((a, b) => a.localeCompare(b))
    .map((pageId) => db.select().from(pages).where(eq(pages.id, pageId)).get())
    .filter((row): row is NonNullable<typeof row> => row !== undefined)
    .map(toJsonObject);
  return { project: toJsonObject(project), notes };
}

export const projectNoteUndo: UndoHandler = {
  type: PROJECT_NOTE_TYPE,
  snapshot(db, userId, projectId) {
    return projectNoteState(db, userId, projectId);
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da nota do projeto inválido.';
    writeRow(db, projects, readObject(snapshot.project, message), now);
    for (const note of readObjects(snapshot.notes, message)) {
      writeRow(db, pages, note, now);
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Área da vida do membro que pediu (2.2)
 * ---------------------------------------------------------------------------------------------- */

/**
 * Tipo de atividade de `PUT /projects/:id/area`: o retrato é a linha do **requester**, viva ou
 * nula. Desfazer devolve a escolha anterior — inclusive apagando a linha que a escrita criou.
 */
export const PROJECT_AREA_TYPE = 'project_area';

export const projectAreaUndo: UndoHandler = {
  type: PROJECT_AREA_TYPE,
  snapshot(db, userId, projectId) {
    const area = db
      .select()
      .from(projectMemberAreas)
      .where(
        and(
          eq(projectMemberAreas.projectId, projectId),
          eq(projectMemberAreas.userId, userId),
          isNull(projectMemberAreas.deletedAt),
        ),
      )
      .get();
    return {
      projectId,
      userId,
      area: area === undefined ? null : toJsonObject(area),
    };
  },
  restore(db, userId, projectId, snapshot, now) {
    const area = readObjectOrNull(snapshot.area, 'Retrato da área do projeto inválido.');
    if (area === null) {
      db.update(projectMemberAreas)
        .set({ deletedAt: now, updatedAt: now })
        .where(
          and(
            eq(projectMemberAreas.projectId, projectId),
            eq(projectMemberAreas.userId, userId),
            isNull(projectMemberAreas.deletedAt),
          ),
        )
        .run();
      return;
    }
    writeRow(db, projectMemberAreas, area, now);
  },
};

/* ------------------------------------------------------------------------------------------------
 * Apagar status com `moveTo` (2.3)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade de apagar status: o retrato leva o status e o destino de cada projeto. */
export const PROJECT_STATUS_DELETE_TYPE = 'project_status_delete';

/**
 * Retrato do status e dos projetos que estavam nele (status e `closed_at`, que a escrita
 * recalcula ao mover). Restaurar devolve o status e o estado anterior de cada projeto.
 */
export const projectStatusDeleteUndo: UndoHandler = {
  type: PROJECT_STATUS_DELETE_TYPE,
  snapshot(db, _userId, statusId) {
    const status = db.select().from(projectStatuses).where(eq(projectStatuses.id, statusId)).get();
    if (status === undefined) {
      return null;
    }
    const moved = db
      .select({ id: projects.id, statusId: projects.statusId, closedAt: projects.closedAt })
      .from(projects)
      .where(and(eq(projects.statusId, statusId), isNull(projects.deletedAt)))
      .orderBy(asc(projects.id))
      .all();
    return { status: toJsonObject(status), projects: moved.map(toJsonObject) };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de status inválido.';
    writeRow(db, projectStatuses, readObject(snapshot.status, message), now);
    for (const project of readObjects(snapshot.projects, message)) {
      const statusId = readNullableString(project.statusId);
      if (statusId === null) {
        throw new ValidationError(message);
      }
      db.update(projects)
        .set({
          statusId,
          closedAt: typeof project.closedAt === 'number' ? project.closedAt : null,
          // O vínculo mudou de novo: a revisão sobe para a tela recarregar (REV-4-10).
          revision: sql`${projects.revision} + 1`,
          updatedAt: now,
        })
        .where(eq(projects.id, readRowId(project, message)))
        .run();
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Apagar marco (2.6)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade de apagar marco: o retrato leva o marco e a posição de cada tarefa. */
export const PROJECT_MILESTONE_DELETE_TYPE = 'project_milestone_delete';

/**
 * Retrato do marco e das tarefas que estavam nele. A escrita devolve as tarefas para
 * "Sem marco"; o desfazer religa cada uma e a posição antiga no grupo.
 */
export const projectMilestoneDeleteUndo: UndoHandler = {
  type: PROJECT_MILESTONE_DELETE_TYPE,
  snapshot(db, _userId, milestoneId) {
    const milestone = db
      .select()
      .from(projectMilestones)
      .where(eq(projectMilestones.id, milestoneId))
      .get();
    if (milestone === undefined) {
      return null;
    }
    const links = db
      .select({ id: tasks.id, milestoneId: tasks.milestoneId, position: tasks.position })
      .from(tasks)
      .where(and(eq(tasks.milestoneId, milestoneId), isNull(tasks.deletedAt)))
      .orderBy(asc(tasks.position), asc(tasks.id))
      .all();
    return { milestone: toJsonObject(milestone), tasks: links.map(toJsonObject) };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de marco inválido.';
    writeRow(db, projectMilestones, readObject(snapshot.milestone, message), now);
    for (const link of readObjects(snapshot.tasks, message)) {
      db.update(tasks)
        .set({
          milestoneId: readNullableString(link.milestoneId),
          position: typeof link.position === 'number' ? link.position : 0,
          updatedAt: now,
        })
        .where(eq(tasks.id, readRowId(link, message)))
        .run();
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Apagar cúpula (2.1)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo de atividade de apagar cúpula: some a cúpula, os membros e os status na mesma transação. */
export const CUPOLA_DELETE_TYPE = 'cupola_delete';

/** Retrato da cúpula, dos membros e dos status; restaurar devolve as três listas ao vivo. */
export const cupolaDeleteUndo: UndoHandler = {
  type: CUPOLA_DELETE_TYPE,
  snapshot(db, _userId, cupolaId) {
    const cupola = db.select().from(cupolas).where(eq(cupolas.id, cupolaId)).get();
    if (cupola === undefined) {
      return null;
    }
    const members = db
      .select()
      .from(cupolaMembers)
      .where(eq(cupolaMembers.cupolaId, cupolaId))
      .orderBy(asc(cupolaMembers.id))
      .all();
    const statuses = db
      .select()
      .from(projectStatuses)
      .where(eq(projectStatuses.cupolaId, cupolaId))
      .orderBy(asc(projectStatuses.position), asc(projectStatuses.id))
      .all();
    return {
      cupola: toJsonObject(cupola),
      members: members.map(toJsonObject),
      statuses: statuses.map(toJsonObject),
    };
  },
  restore(db, _userId, _entityId, snapshot, now) {
    const message = 'Retrato da exclusão de cúpula inválido.';
    writeRow(db, cupolas, readObject(snapshot.cupola, message), now);
    for (const member of readObjects(snapshot.members, message)) {
      writeRow(db, cupolaMembers, member, now);
    }
    for (const status of readObjects(snapshot.statuses, message)) {
      writeRow(db, projectStatuses, status, now);
    }
  },
};

/* ------------------------------------------------------------------------------------------------
 * Desfazer dos retratos da fase 6: papel atual e destino coerente (SEG-6-05)
 * ---------------------------------------------------------------------------------------------- */

/** Tipo da remoção de membro; o retrato é lido por `cupolas.ts`, a checagem fica aqui. */
export const CUPOLA_MEMBER_REMOVE_TYPE = 'cupola_member_remove';

/** Mensagem do conflito do desfazer (REV-0-01), usada pelo serviço e pela checagem de destino. */
export const UNDO_STALE_MESSAGE =
  'Este item foi alterado depois; desfaça primeiro a alteração mais recente.';

function requiredString(value: unknown, message: string): string {
  if (typeof value !== 'string') {
    throw new ValidationError(message);
  }
  return value;
}

function conflict(): never {
  throw new ConflictError(UNDO_STALE_MESSAGE);
}

/** Papel vivo do usuário na cúpula; a cúpula apagada não dá papel a ninguém (2.1 e 6.2). */
function liveCupolaRole(
  db: CupulaDatabase,
  cupolaId: string,
  userId: string,
): CupolaRole | undefined {
  const cupola = db.select().from(cupolas).where(eq(cupolas.id, cupolaId)).get();
  if (cupola === undefined || cupola.deletedAt !== null) {
    return undefined;
  }
  const membership = db
    .select({ role: cupolaMembers.role })
    .from(cupolaMembers)
    .where(
      and(
        eq(cupolaMembers.cupolaId, cupolaId),
        eq(cupolaMembers.userId, userId),
        isNull(cupolaMembers.deletedAt),
      ),
    )
    .get();
  if (membership !== undefined) {
    return membership.role;
  }
  return cupola.isPersonal && cupola.userId === userId ? 'owner' : undefined;
}

function assertLiveRole(
  db: CupulaDatabase,
  userId: string,
  cupolaId: string,
  minimum: CupolaRole,
): void {
  const role = liveCupolaRole(db, cupolaId, userId);
  if (role === undefined || ROLE_RANK[role] < ROLE_RANK[minimum]) {
    conflict();
  }
}

/** Projeto vivo de uma cúpula viva; o desfazer nunca escreve em projeto apagado. */
function liveProjectCupola(
  db: CupulaDatabase,
  projectId: string,
  userId: string,
  minimum: CupolaRole,
): void {
  const project = db
    .select({ cupolaId: projects.cupolaId, deletedAt: projects.deletedAt })
    .from(projects)
    .where(eq(projects.id, projectId))
    .get();
  if (project === undefined || project.deletedAt !== null) {
    conflict();
  }
  assertLiveRole(db, userId, project.cupolaId, minimum);
}

/** Tarefa viva e ainda no projeto do retrato, ou "Avulsas"; qualquer outro destino é conflito. */
function assertTaskDestination(db: CupulaDatabase, link: JsonObject, projectId: string): void {
  const message = 'Retrato da exclusão inválido.';
  const row = db
    .select({
      projectId: tasks.projectId,
      milestoneId: tasks.milestoneId,
      deletedAt: tasks.deletedAt,
    })
    .from(tasks)
    .where(eq(tasks.id, readRowId(link, message)))
    .get();
  if (row === undefined || row.deletedAt !== null) {
    conflict();
  }
  if (row.projectId !== null && row.projectId !== projectId) {
    conflict();
  }
}

/**
 * Confere, antes de qualquer restauração, que quem desfaz ainda manda na cúpula do retrato e
 * que o destino continua coerente (2.1, 2.2, 2.3, 2.4, 2.6 e 6.2). Recusa com o conflito do
 * desfazer (409) e não deixa a restauração pela metade (SEG-6-05).
 */
export function assertUndoDestination(
  db: CupulaDatabase,
  userId: string,
  entityType: string,
  entityId: string,
  snapshot: JsonObject,
): void {
  const projectMessage = 'Retrato da exclusão de projeto inválido.';
  const milestoneMessage = 'Retrato da exclusão de marco inválido.';
  switch (entityType) {
    case PROJECT_DELETE_TYPE: {
      const project = readObject(snapshot.project, projectMessage);
      const projectId = readRowId(project, projectMessage);
      const cupolaId = requiredString(project.cupolaId, projectMessage);
      assertLiveRole(db, userId, cupolaId, 'owner');
      const statuses = db
        .select()
        .from(projectStatuses)
        .where(and(eq(projectStatuses.cupolaId, cupolaId), isNull(projectStatuses.deletedAt)))
        .all();
      const statusId = readNullableString(project.statusId);
      if (
        !statuses.some((status) => status.id === statusId) &&
        defaultStatusFor(statuses) === null
      ) {
        conflict();
      }
      const note = readObjectOrNull(snapshot.note, projectMessage);
      if (note !== null && readNullableString(note.cupolaId) !== cupolaId) {
        conflict();
      }
      for (const milestone of readObjects(snapshot.milestones, projectMessage)) {
        if (readNullableString(milestone.projectId) !== projectId) {
          conflict();
        }
      }
      for (const area of readObjects(snapshot.areas, projectMessage)) {
        if (readNullableString(area.projectId) !== projectId) {
          conflict();
        }
      }
      for (const link of readObjects(snapshot.tasks, projectMessage)) {
        if (readNullableString(link.projectId) !== projectId) {
          conflict();
        }
        assertTaskDestination(db, link, projectId);
      }
      return;
    }
    case PROJECT_NOTE_TYPE: {
      const project = readObject(snapshot.project, 'Retrato da nota do projeto inválido.');
      const cupolaId = requiredString(project.cupolaId, 'Retrato da nota do projeto inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      const current = db
        .select({ deletedAt: projects.deletedAt })
        .from(projects)
        .where(eq(projects.id, readRowId(project, 'Retrato da nota do projeto inválido.')))
        .get();
      if (current === undefined || current.deletedAt !== null) {
        conflict();
      }
      for (const note of readObjects(snapshot.notes, 'Retrato da nota do projeto inválido.')) {
        const noteCupola = readNullableString(note.cupolaId);
        if (noteCupola !== null && noteCupola !== cupolaId) {
          conflict();
        }
      }
      return;
    }
    case PROJECT_AREA_TYPE:
      liveProjectCupola(db, entityId, userId, 'viewer');
      return;
    case PROJECT_STATUS_DELETE_TYPE: {
      const status = readObject(snapshot.status, 'Retrato da exclusão de status inválido.');
      const cupolaId = requiredString(status.cupolaId, 'Retrato da exclusão de status inválido.');
      assertLiveRole(db, userId, cupolaId, 'owner');
      return;
    }
    case PROJECT_MILESTONE_DELETE_TYPE: {
      const milestone = readObject(snapshot.milestone, milestoneMessage);
      const milestoneId = readRowId(milestone, milestoneMessage);
      const projectId = requiredString(milestone.projectId, milestoneMessage);
      liveProjectCupola(db, projectId, userId, 'editor');
      for (const link of readObjects(snapshot.tasks, milestoneMessage)) {
        if (readNullableString(link.milestoneId) !== milestoneId) {
          conflict();
        }
        const row = db
          .select({
            projectId: tasks.projectId,
            milestoneId: tasks.milestoneId,
            deletedAt: tasks.deletedAt,
          })
          .from(tasks)
          .where(eq(tasks.id, readRowId(link, milestoneMessage)))
          .get();
        if (
          row === undefined ||
          row.deletedAt !== null ||
          row.projectId !== projectId ||
          (row.milestoneId !== null && row.milestoneId !== milestoneId)
        ) {
          conflict();
        }
      }
      return;
    }
    case CUPOLA_DELETE_TYPE: {
      const cupola = readObject(snapshot.cupola, 'Retrato da exclusão de cúpula inválido.');
      if (requiredString(cupola.userId, 'Retrato da exclusão de cúpula inválido.') !== userId) {
        conflict();
      }
      return;
    }
    case CUPOLA_MEMBER_REMOVE_TYPE: {
      const membership = readObject(snapshot.membership, 'Retrato da remoção de membro inválido.');
      const cupolaId = requiredString(
        membership.cupolaId,
        'Retrato da remoção de membro inválido.',
      );
      assertLiveRole(db, userId, cupolaId, 'owner');
      return;
    }
    case 'project': {
      const cupolaId = requiredString(snapshot.cupolaId, 'Retrato do projeto inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      return;
    }
    case 'project_status': {
      const cupolaId = requiredString(snapshot.cupolaId, 'Retrato do status inválido.');
      assertLiveRole(db, userId, cupolaId, 'editor');
      return;
    }
    case 'project_milestone':
      liveProjectCupola(
        db,
        requiredString(snapshot.projectId, 'Retrato do marco inválido.'),
        userId,
        'editor',
      );
      return;
    case 'project_member_area':
      liveProjectCupola(
        db,
        requiredString(snapshot.projectId, 'Retrato da área do projeto inválido.'),
        userId,
        'viewer',
      );
      return;
    case 'cupola':
      if (requiredString(snapshot.userId, 'Retrato da cúpula inválido.') !== userId) {
        conflict();
      }
      return;
    default:
      return;
  }
}

/**
 * Entidades da fase 0 e os tipos da fase 1 que já nascem registrados. Módulos novos usam
 * `registry.get(type)` em vez de registrar de novo: o tipo repetido é erro na construção.
 */
export function createRegistry(): EntityRegistry {
  const registry = new EntityRegistry();
  registry.register({ type: 'tag', table: tags, linkable: true, undoable: true });
  registry.register({ type: 'life_area', table: lifeAreas, linkable: true, undoable: true });
  registry.register({
    type: 'reminder',
    table: reminders,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({ title: text(row.title), body: '' }),
  });
  registry.register({ type: 'link', table: links, linkable: false, undoable: true });
  registry.register({
    type: 'file',
    table: files,
    linkable: true,
    undoable: true,
    searchDoc: (row) => ({
      title: text(row.originalName),
      // O FTS recebe o mesmo teto das outras entidades (contrato 2.1, 2.13 e 6.4; REV-1-05).
      body: text(row.extractedText).slice(0, NOTE_LIMITS.indexedTextLength),
    }),
    // O texto extraído do arquivo não entra no histórico (SEG-1-01).
    contentColumns: ['extractedText'],
  });
  registry.register({
    type: 'notification',
    table: notifications,
    linkable: false,
    undoable: false,
  });
  registry.register(pageEntity);
  registry.register(noteTemplateEntity);
  registry.register(pageVersionEntity);
  registry.register(noteDbRowEntity);
  // Fase 2 (3.4): a agenda entra no mesmo registro. `event_exception` não é entidade de topo.
  registry.register(calendarEntity);
  registry.register(eventEntity);
  registry.register(taskEntity);
  registry.register(routineEntity);
  registry.register(routineStepEntity);
  registry.register(routineCheckEntity);
  // Fase 3 (3.4): os quatro tipos da integração com o Google entram no mesmo registro; os
  // dois de estado interno do motor (fila e `state`/PKCE) não entram.
  registry.register(calendarAccountEntity);
  registry.register(calendarAccountCalendarEntity);
  registry.register(calendarConflictEntity);
  registry.register(calendarMirrorSeriesEntity);
  // Fase 4 (3.4): hábitos, metas e a Roda da Vida entram no mesmo registro. `habit_log` e
  // `goal_checkin` são desfazíveis, mas não recebem vínculo nem tag.
  registry.register(habitEntity);
  registry.register(habitLogEntity);
  registry.register(goalEntity);
  registry.register(goalCheckinEntity);
  registry.register(goalMilestoneEntity);
  registry.register(lifeWheelScoreEntity);
  // Fase 5 (3.4): contas, categorias, lançamentos, recorrências, orçamento e lote importado
  // no mesmo registro. Conta, lançamento e recorrência aceitam vínculo e busca; o resto não.
  registry.register(financeAccountEntity);
  registry.register(financeCategoryEntity);
  registry.register(financeTransactionEntity);
  registry.register(financeRecurrenceEntity);
  registry.register(financeBudgetEntity);
  registry.register(financeImportBatchEntity);
  // Fase 6 (3.4): cúpulas, membros, projetos, status, marcos e a área por membro no mesmo
  // registro. Só o projeto aceita vínculo e busca; todos entram no desfazer. Os manipuladores
  // dos estados compostos nascem aqui porque os serviços de cúpula e projeto (B2 e B3) ainda
  // não existem: quando chegarem, usam `findUndoHandler` e não registram de novo.
  registry.register(cupolaEntity);
  registry.register(cupolaMemberEntity);
  registry.register(projectEntity);
  registry.register(projectStatusEntity);
  registry.register(projectMilestoneEntity);
  registry.register(projectMemberAreaEntity);
  registry.registerUndoHandler(projectDeleteUndo);
  registry.registerUndoHandler(projectNoteUndo);
  registry.registerUndoHandler(projectAreaUndo);
  registry.registerUndoHandler(projectStatusDeleteUndo);
  registry.registerUndoHandler(projectMilestoneDeleteUndo);
  registry.registerUndoHandler(cupolaDeleteUndo);
  registry.registerUndoHandler(lifeAreaOrderUndo);
  return registry;
}
