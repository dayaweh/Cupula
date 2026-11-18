import { and, asc, eq, isNull } from 'drizzle-orm';
import { LIMITS, NOTE_LIMITS } from '@cupula/contracts';
import {
  calendarAccountCalendars,
  calendarAccounts,
  calendarMirrorSeries,
  calendars,
  calendarSyncConflicts,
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
  reminders,
  routineChecks,
  routines,
  routineSteps,
  tags,
  tasks,
} from '@cupula/db';
import type { CupulaDatabase, JsonObject } from '@cupula/db';
import { EntityRegistry } from './registry.ts';
import type { EntityDefinition, SearchDoc } from './registry.ts';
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
  registry.registerUndoHandler(lifeAreaOrderUndo);
  return registry;
}
