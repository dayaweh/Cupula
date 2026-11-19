import { describe, expect, it } from 'vitest';
import {
  cursorQuerySchema,
  ERROR_HTTP_STATUS,
  errorCodeSchema,
  errorEnvelopeSchema,
  LIMITS,
  linkCreateInputSchema,
  linkListSchema,
  linkReadSchema,
  linkSchema,
  noteTemplateDetailSchema,
  noteTemplateInputSchema,
  noteTemplateListSchema,
  noteTemplateParamsSchema,
  noteTemplateRefSchema,
  noteTemplateSummarySchema,
  noteTemplateUpdateInputSchema,
  NOTE_DB_LIMITS,
  noteDbBlockParamsSchema,
  noteDbFieldInputSchema,
  noteDbFieldListSchema,
  noteDbFieldReplaceInputSchema,
  noteDbRowInputSchema,
  noteDbRowListSchema,
  noteDbRowUpdateInputSchema,
  pageAttachedSchema,
  pageContentConflictDetailsSchema,
  pageContentInputSchema,
  pageContentRequestSchema,
  pageContentResultSchema,
  pageCreateInputSchema,
  pageCreateRequestSchema,
  pageDetailSchema,
  pageGraphQuerySchema,
  pageGraphSchema,
  pageLinkListSchema,
  pageLinkTargetListSchema,
  pageLinkTargetQuerySchema,
  pageLinkTargetSchema,
  pageListQuerySchema,
  pageListSchema,
  pageMoveInputSchema,
  pagePurgeResultSchema,
  pageSummarySchema,
  pageTrashQuerySchema,
  pageTrashResultSchema,
  pageUpdateInputSchema,
  pageVersionCreateInputSchema,
  pageVersionDetailSchema,
  pageVersionListSchema,
  pageVersionRestoreInputSchema,
  pageVersionRestoreResultSchema,
  pageVersionSummarySchema,
  MAX_OWN_TEMPLATES,
  MAX_PAGE_DEPTH,
  reminderCreateInputSchema,
  reminderListQuerySchema,
  reminderSchema,
} from './index.ts';

/* ------------------------------------------------------------------------------------------------
 * Construtores determinísticos. Os `blockId`s saem de um contador, como em `notes-doc.test.ts`.
 * ---------------------------------------------------------------------------------------------- */

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const NOW = 1_760_000_000_000;

let blockCounter = 0;

function uid(): string {
  blockCounter += 1;
  const tail = (0x5a1b2c000000 + blockCounter).toString(16).padStart(12, '0');
  return `01938f3e-7b2a-7c41-9d3e-${tail}`;
}

interface JsonObject {
  readonly [key: string]: unknown;
}

function paragraph(text?: string): JsonObject {
  return text === undefined
    ? { type: 'paragraph', attrs: { blockId: uid() } }
    : {
        type: 'paragraph',
        attrs: { blockId: uid() },
        content: [{ type: 'text', text }],
      };
}

function imageBlock(fileId: string): JsonObject {
  return { type: 'imageBlock', attrs: { blockId: uid(), fileId } };
}

function doc(...content: readonly JsonObject[]): JsonObject {
  return { type: 'doc', attrs: { version: 1 }, content };
}

function summary(overrides: JsonObject = {}): JsonObject {
  return {
    id: ID,
    parentId: null,
    title: 'Reunião de segunda',
    icon: '📝',
    coverFileId: null,
    coverColor: null,
    position: 0,
    isFavorite: false,
    isPinned: false,
    inboxedAt: null,
    contentUpdatedAt: NOW,
    hasChildren: false,
    childCount: 0,
    createdAt: NOW,
    updatedAt: NOW,
    deletedAt: null,
    ...overrides,
  };
}

function details(overrides: JsonObject = {}): JsonObject {
  return {
    ...summary(overrides),
    doc: doc(paragraph('texto')),
    revision: 1,
    ancestors: [{ id: OTHER_ID, title: 'Projetos', icon: null }],
    ...overrides,
  };
}

function versionSummary(overrides: JsonObject = {}): JsonObject {
  return {
    id: ID,
    pageId: OTHER_ID,
    title: 'Reunião de segunda',
    kind: 'manual',
    label: 'Antes do almoço',
    actorType: 'user',
    revision: 3,
    size: 1_024,
    partial: false,
    createdAt: NOW,
    updatedAt: NOW,
    ...overrides,
  };
}

function dbFieldInput(overrides: JsonObject = {}): JsonObject {
  return {
    key: 'status',
    label: 'Status',
    fieldType: 'select',
    options: [
      { id: 'todo', label: 'A fazer', color: '#12abEF' },
      { id: 'done', label: 'Feito', color: null },
    ],
    ...overrides,
  };
}

function graphNode(index: number): JsonObject {
  return { id: ID, title: `Nota ${index}`, icon: null };
}

/* ------------------------------------------------------------------------------------------------
 * Existência e forma dos schemas da seção 5.6
 * ---------------------------------------------------------------------------------------------- */

describe('páginas: schemas da seção 5.1', () => {
  it('aceita um resumo e um detalhe válidos', () => {
    expect(pageSummarySchema.safeParse(summary()).success).toBe(true);
    expect(pageDetailSchema.safeParse(details()).success).toBe(true);
    expect(pageListSchema.safeParse({ items: [summary()], nextCursor: null }).success).toBe(true);
  });

  it('a nota de cúpula devolve cupolaId e myRole, e não existe notePrivate (5.6)', () => {
    const parsed = pageDetailSchema.parse({ ...details(), cupolaId: OTHER_ID, myRole: 'editor' });
    expect(parsed.cupolaId).toBe(OTHER_ID);
    expect(parsed.myRole).toBe('editor');
    // Página pessoal: cúpula nula e papel nulo.
    const personal = pageDetailSchema.parse(details());
    expect(personal.cupolaId).toBeNull();
    expect(personal.myRole).toBeNull();
    expect(pageDetailSchema.safeParse({ ...details(), myRole: 'admin' }).success).toBe(false);
    expect('notePrivate' in pageDetailSchema.shape).toBe(false);
  });

  it('o detalhe exige doc, revisão e ancestrais', () => {
    const base = summary();
    expect(pageDetailSchema.safeParse(base).success).toBe(false);
    expect(
      pageDetailSchema.safeParse({ ...base, doc: doc(paragraph()), revision: 1 }).success,
    ).toBe(false);
    expect(
      pageDetailSchema.safeParse({ ...base, doc: doc(paragraph()), revision: 1, ancestors: [] })
        .success,
    ).toBe(true);
  });

  it('revisão começa em 1 e é inteira', () => {
    expect(pageDetailSchema.safeParse(details({ revision: 0 })).success).toBe(false);
    expect(pageDetailSchema.safeParse(details({ revision: 1.5 })).success).toBe(false);
  });

  it('entrada de criação recusa campo fora do contrato', () => {
    expect(pageCreateInputSchema.safeParse({ title: 'Nova nota' }).success).toBe(true);
    expect(pageCreateInputSchema.safeParse({}).success).toBe(true);
    expect(pageCreateInputSchema.safeParse({ title: 'x', titleKey: 'x' }).success).toBe(false);
    expect(pageCreateInputSchema.safeParse({ title: 'x', blockId: ID }).success).toBe(false);
  });

  it('o painel attached devolve o projeto ligado, nulo fora da nota de projeto (4.5)', () => {
    const base = { tasks: [], events: [], reminders: [] };
    // Resposta antiga (fase 1 a 5) continua válida: o campo nasce nulo.
    expect(pageAttachedSchema.parse(base).project).toBeNull();

    const project = { id: ID, cupolaId: OTHER_ID, name: 'Reforma da cozinha', palette: 'blue' };
    expect(pageAttachedSchema.parse({ ...base, project }).project).toEqual(project);
    expect(
      pageAttachedSchema.safeParse({ ...base, project: { ...project, palette: '#112233' } })
        .success,
    ).toBe(false);
    expect(
      pageAttachedSchema.safeParse({ ...base, project: { ...project, name: '' } }).success,
    ).toBe(false);
  });

  it('captura rápida aceita inbox, modelo e documento', () => {
    expect(
      pageCreateInputSchema.safeParse({
        inbox: true,
        templateRef: 'b.meeting',
        doc: doc(paragraph('pauta')),
      }).success,
    ).toBe(true);
  });

  it('patch de metadados exige ao menos um campo e recusa extra', () => {
    expect(pageUpdateInputSchema.safeParse({ isFavorite: true }).success).toBe(true);
    expect(pageUpdateInputSchema.safeParse({ title: '' }).success).toBe(true);
    expect(pageUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(pageUpdateInputSchema.safeParse({ isFavorite: true, titleKey: 'x' }).success).toBe(
      false,
    );
    expect(pageUpdateInputSchema.safeParse({ coverColor: 'red' }).success).toBe(false);
    expect(pageUpdateInputSchema.safeParse({ coverFileId: 'nao-uuid' }).success).toBe(false);
  });

  it('mover exige parentId (nulo = raiz) e posição', () => {
    expect(pageMoveInputSchema.safeParse({ parentId: null, position: 0 }).success).toBe(true);
    expect(pageMoveInputSchema.safeParse({ parentId: ID, position: 2 }).success).toBe(true);
    expect(pageMoveInputSchema.safeParse({ parentId: null }).success).toBe(false);
    expect(pageMoveInputSchema.safeParse({ parentId: null, position: -1 }).success).toBe(false);
    expect(
      pageMoveInputSchema.safeParse({ parentId: null, position: 0, afterId: ID }).success,
    ).toBe(false);
  });

  it('lixeira e purga devolvem as contagens do contrato', () => {
    expect(pageTrashResultSchema.parse({ ok: true, trashed: 3 })).toEqual({
      ok: true,
      trashed: 3,
    });
    expect(
      pagePurgeResultSchema.safeParse({ pages: 1, files: 2, blobs: 2, links: 4 }).success,
    ).toBe(true);
    expect(pagePurgeResultSchema.safeParse({ pages: 1, files: 2, blobs: 2 }).success).toBe(false);
  });
});

describe('conteúdo e revisão otimista', () => {
  it('exige baseRevision inteira a partir de 1', () => {
    const valid = { baseRevision: 1, doc: doc(paragraph('oi')) };
    expect(pageContentInputSchema.safeParse(valid).success).toBe(true);
    expect(pageContentInputSchema.safeParse({ ...valid, baseRevision: 0 }).success).toBe(false);
    expect(pageContentInputSchema.safeParse({ ...valid, baseRevision: 1.5 }).success).toBe(false);
    expect(pageContentInputSchema.safeParse({ ...valid, baseRevision: '1' }).success).toBe(false);
    expect(pageContentInputSchema.safeParse({ doc: doc(paragraph()) }).success).toBe(false);
    expect(pageContentInputSchema.safeParse({ ...valid, revision: 2 }).success).toBe(false);
  });

  it('o corpo da rota entrega o documento cru para o serviço validar uma vez (REV-1-10)', () => {
    const invalidDoc = {
      type: 'doc',
      attrs: { version: 1 },
      content: [{ type: 'script', attrs: { blockId: ID } }],
    };
    // O schema de entrada (cliente) continua fechado; o da rota só confere a forma externa.
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: invalidDoc }).success).toBe(
      false,
    );
    expect(pageContentRequestSchema.safeParse({ baseRevision: 1, doc: invalidDoc }).success).toBe(
      true,
    );
    expect(pageCreateInputSchema.safeParse({ doc: invalidDoc }).success).toBe(false);
    expect(pageCreateRequestSchema.safeParse({ doc: invalidDoc }).success).toBe(true);
  });

  it('resultado aceita versão criada ou nula', () => {
    expect(
      pageContentResultSchema.safeParse({ revision: 2, updatedAt: NOW, versionId: OTHER_ID })
        .success,
    ).toBe(true);
    expect(
      pageContentResultSchema.safeParse({ revision: 2, updatedAt: NOW, versionId: null }).success,
    ).toBe(true);
    expect(
      pageContentResultSchema.safeParse({ revision: 0, updatedAt: NOW, versionId: null }).success,
    ).toBe(false);
  });

  it('409 traz currentRevision e updatedAt', () => {
    expect(
      pageContentConflictDetailsSchema.safeParse({ currentRevision: 7, updatedAt: NOW }).success,
    ).toBe(true);
    expect(
      pageContentConflictDetailsSchema.safeParse({ currentRevision: 0, updatedAt: NOW }).success,
    ).toBe(false);
  });
});

describe('versões: schemas da seção 5.2', () => {
  it('aceita resumo, detalhe e lista', () => {
    expect(pageVersionSummarySchema.safeParse(versionSummary()).success).toBe(true);
    expect(
      pageVersionDetailSchema.safeParse({
        ...versionSummary(),
        doc: doc(paragraph()),
        data: null,
      }).success,
    ).toBe(true);
    expect(
      pageVersionListSchema.safeParse({ items: [versionSummary()], nextCursor: null }).success,
    ).toBe(true);
  });

  it('kind e actorType são listas fechadas', () => {
    expect(pageVersionSummarySchema.safeParse(versionSummary({ kind: 'auto' })).success).toBe(true);
    expect(
      pageVersionSummarySchema.safeParse(versionSummary({ kind: 'pre_restore' })).success,
    ).toBe(true);
    expect(pageVersionSummarySchema.safeParse(versionSummary({ kind: 'snapshot' })).success).toBe(
      false,
    );
    expect(pageVersionSummarySchema.safeParse(versionSummary({ actorType: 'sync' })).success).toBe(
      false,
    );
  });

  it('criação manual aceita rótulo opcional e restauração exige revisão', () => {
    expect(pageVersionCreateInputSchema.safeParse({}).success).toBe(true);
    expect(pageVersionCreateInputSchema.safeParse({ label: 'Antes de reescrever' }).success).toBe(
      true,
    );
    expect(pageVersionCreateInputSchema.safeParse({ label: '   ' }).success).toBe(false);
    expect(pageVersionCreateInputSchema.safeParse({ label: 'x', kind: 'manual' }).success).toBe(
      false,
    );
    expect(pageVersionRestoreInputSchema.safeParse({ baseRevision: 3 }).success).toBe(true);
    expect(pageVersionRestoreInputSchema.safeParse({ baseRevision: 0 }).success).toBe(false);
    expect(pageVersionRestoreInputSchema.safeParse({}).success).toBe(false);
  });

  it('o resultado da restauração é o detalhe mais `restoredData` e `partial`', () => {
    expect(
      pageVersionRestoreResultSchema.safeParse({
        ...details(),
        restoredData: false,
        partial: true,
      }).success,
    ).toBe(true);
    // Os dois avisos são obrigatórios e booleanos.
    expect(pageVersionRestoreResultSchema.safeParse(details()).success).toBe(false);
    expect(
      pageVersionRestoreResultSchema.safeParse({
        ...details(),
        restoredData: 'sim',
        partial: false,
      }).success,
    ).toBe(false);
  });
});

describe('vínculos, backlinks e grafo', () => {
  it('backlink carrega o estado do vínculo, inclusive pendente', () => {
    const resolved = {
      linkId: ID,
      pageId: OTHER_ID,
      title: 'Outra nota',
      icon: null,
      targetId: ID,
      targetTitleKey: 'reuniao de segunda',
      pending: false,
      deletedAt: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(pageLinkListSchema.safeParse({ items: [resolved], nextCursor: null }).success).toBe(
      true,
    );
    expect(
      pageLinkListSchema.safeParse({
        items: [{ ...resolved, targetId: null, targetTitleKey: 'nota futura', pending: true }],
        nextCursor: null,
      }).success,
    ).toBe(true);
  });

  it('o grafo respeita 500 nós, 2 000 arestas e truncamento', () => {
    const nodes = Array.from({ length: LIMITS.graphNodes }, (_value, index) => graphNode(index));
    const edge = { sourceId: ID, targetId: OTHER_ID };
    expect(pageGraphSchema.safeParse({ nodes, edges: [edge], truncated: false }).success).toBe(
      true,
    );
    expect(
      pageGraphSchema.safeParse({
        nodes: [...nodes, graphNode(1)],
        edges: [edge],
        truncated: true,
      }).success,
    ).toBe(false);
    expect(
      pageGraphSchema.safeParse({
        nodes: [],
        edges: Array.from({ length: LIMITS.graphEdges + 1 }, () => edge),
        truncated: true,
      }).success,
    ).toBe(false);
  });

  it('profundidade do grafo vai de 1 a 2 e vem como texto na query', () => {
    expect(pageGraphQuerySchema.parse({})).toEqual({ depth: 1 });
    expect(pageGraphQuerySchema.parse({ depth: '2' }).depth).toBe(2);
    expect(pageGraphQuerySchema.safeParse({ depth: '3' }).success).toBe(false);
    expect(pageGraphQuerySchema.safeParse({ depth: '0' }).success).toBe(false);
    expect(pageGraphQuerySchema.safeParse({ pageId: 'nao-uuid' }).success).toBe(false);
    expect(pageGraphQuerySchema.safeParse({ depth: 1, extra: true }).success).toBe(false);
  });

  it('autocomplete do [[ ]] aceita até 10 itens e termo de 120', () => {
    const item = { id: ID, title: 'Nota', icon: '📌' };
    expect(pageLinkTargetSchema.safeParse(item).success).toBe(true);
    expect(pageLinkTargetListSchema.safeParse({ items: [item] }).success).toBe(true);
    expect(
      pageLinkTargetListSchema.safeParse({
        items: Array.from({ length: 11 }, () => item),
      }).success,
    ).toBe(false);
    expect(pageLinkTargetQuerySchema.parse({ q: '  nota  ' }).q).toBe('nota');
    expect(pageLinkTargetQuerySchema.safeParse({ q: 'a'.repeat(120) }).success).toBe(true);
    expect(pageLinkTargetQuerySchema.safeParse({ q: 'a'.repeat(121) }).success).toBe(false);
    expect(pageLinkTargetQuerySchema.safeParse({ q: '' }).success).toBe(false);
    expect(pageLinkTargetQuerySchema.safeParse({ q: 'x', limit: 5 }).success).toBe(false);
    // Fase 6 (4.5 e 5.5): a nota de cúpula pede o autocomplete dentro da própria cúpula.
    expect(pageLinkTargetQuerySchema.parse({ q: '  nota  ', cupolaId: OTHER_ID }).cupolaId).toBe(
      OTHER_ID,
    );
    expect(pageLinkTargetQuerySchema.parse({ q: 'nota' }).cupolaId).toBeUndefined();
    expect(pageLinkTargetQuerySchema.safeParse({ q: 'nota', cupolaId: 'nao-e-uuid' }).success).toBe(
      false,
    );
  });
});

describe('links e lembretes: mudanças compatíveis da seção 5.5', () => {
  it('link de leitura aceita alvo pendente e a chave de título', () => {
    const base = {
      id: ID,
      sourceType: 'page',
      sourceId: OTHER_ID,
      targetType: 'page',
      targetId: null,
      relation: 'mentions',
      meta: null,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(linkReadSchema.safeParse({ ...base, targetTitleKey: 'nota futura' }).success).toBe(true);
    // Resposta antiga, sem a coluna preenchida, continua válida.
    expect(linkReadSchema.safeParse(base).success).toBe(true);
    expect(linkListSchema.safeParse({ items: [base], nextCursor: null }).success).toBe(true);
    // A leitura aceita o alvo pendente; a criação continua exigindo alvo resolvido.
    expect(linkSchema.safeParse(base).success).toBe(true);
    expect(
      linkCreateInputSchema.safeParse({
        sourceType: 'page',
        sourceId: OTHER_ID,
        targetType: 'page',
        targetId: null,
        relation: 'mentions',
      }).success,
    ).toBe(false);
  });

  it('lembrete ganha blockId opcional só para página', () => {
    const base = { title: 'Rever bloco', dueAt: NOW };
    expect(reminderCreateInputSchema.safeParse(base).success).toBe(true);
    expect(
      reminderCreateInputSchema.safeParse({
        ...base,
        entityType: 'page',
        entityId: ID,
        blockId: OTHER_ID,
      }).success,
    ).toBe(true);
    expect(
      reminderCreateInputSchema.safeParse({
        ...base,
        entityType: 'tag',
        entityId: ID,
        blockId: OTHER_ID,
      }).success,
    ).toBe(false);
    expect(
      reminderCreateInputSchema.safeParse({
        ...base,
        entityType: 'page',
        entityId: ID,
        blockId: 'bloco-1',
      }).success,
    ).toBe(false);
  });

  it('filtro por blockId é inteiro válido e a resposta antiga continua válida', () => {
    expect(reminderListQuerySchema.safeParse({ blockId: ID }).success).toBe(true);
    expect(reminderListQuerySchema.safeParse({ blockId: 'x' }).success).toBe(false);
    const row = {
      id: ID,
      title: 'Rever bloco',
      dueAt: NOW,
      rrule: null,
      status: 'pending',
      snoozedUntil: null,
      entityType: 'page',
      entityId: OTHER_ID,
      createdAt: NOW,
      updatedAt: NOW,
    };
    const parsed = reminderSchema.safeParse(row);
    expect(parsed.success).toBe(true);
    expect(parsed.success && parsed.data.blockId).toBeUndefined();
  });
});

describe('banco de dados do bloco: schemas da seção 5.3', () => {
  it('campo de seleção aceita opções e recusa repetição', () => {
    expect(noteDbFieldInputSchema.safeParse(dbFieldInput()).success).toBe(true);
    expect(
      noteDbFieldInputSchema.safeParse({
        ...dbFieldInput(),
        options: [
          { id: 'a', label: 'A', color: null },
          { id: 'a', label: 'B', color: null },
        ],
      }).success,
    ).toBe(false);
    expect(
      noteDbFieldInputSchema.safeParse({
        ...dbFieldInput(),
        options: [
          { id: 'a', label: 'Mesmo', color: null },
          { id: 'b', label: 'mesmo', color: null },
        ],
      }).success,
    ).toBe(false);
  });

  it('só o campo de seleção tem opções e a chave segue o padrão', () => {
    expect(noteDbFieldInputSchema.safeParse({ ...dbFieldInput(), fieldType: 'text' }).success).toBe(
      false,
    );
    expect(noteDbFieldInputSchema.safeParse({ ...dbFieldInput(), key: 'Status' }).success).toBe(
      false,
    );
    expect(noteDbFieldInputSchema.safeParse({ ...dbFieldInput(), key: '1status' }).success).toBe(
      false,
    );
    expect(
      noteDbFieldInputSchema.safeParse({ ...dbFieldInput(), options: null, fieldType: 'text' })
        .success,
    ).toBe(true);
  });

  it('substituir campos recusa chave repetida e acima de 30', () => {
    expect(noteDbFieldReplaceInputSchema.safeParse({ fields: [dbFieldInput()] }).success).toBe(
      true,
    );
    expect(
      noteDbFieldReplaceInputSchema.safeParse({
        fields: [dbFieldInput(), dbFieldInput({ label: 'Outro' })],
      }).success,
    ).toBe(false);
    expect(
      noteDbFieldReplaceInputSchema.safeParse({
        fields: Array.from({ length: NOTE_DB_LIMITS.fieldsPerBlock + 1 }, (_value, index) =>
          dbFieldInput({ key: `campo_${index}`, options: null, fieldType: 'text' }),
        ),
      }).success,
    ).toBe(false);
    expect(noteDbFieldReplaceInputSchema.safeParse({ fields: [], extra: true }).success).toBe(
      false,
    );
  });

  it('lista de campos tem teto de 30', () => {
    const field = {
      id: ID,
      pageId: OTHER_ID,
      blockId: ID,
      key: 'status',
      label: 'Status',
      fieldType: 'select',
      options: null,
      position: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(noteDbFieldListSchema.safeParse({ items: [] }).success).toBe(true);
    expect(
      noteDbFieldListSchema.safeParse({
        items: Array.from({ length: NOTE_DB_LIMITS.fieldsPerBlock + 1 }, () => field),
      }).success,
    ).toBe(false);
  });

  it('valores de célula são texto, número finito, booleano ou nulo', () => {
    expect(
      noteDbRowInputSchema.safeParse({
        values: { titulo: 'Feito', horas: 2.5, ok: true, nota: null },
      }).success,
    ).toBe(true);
    expect(noteDbRowInputSchema.safeParse({ values: { Horas: 1 } }).success).toBe(false);
    expect(
      noteDbRowInputSchema.safeParse({ values: { horas: Number.POSITIVE_INFINITY } }).success,
    ).toBe(false);
    expect(noteDbRowInputSchema.safeParse({ values: { horas: 1 }, extra: true }).success).toBe(
      false,
    );
  });

  it('patch de linha exige ao menos um campo', () => {
    expect(noteDbRowUpdateInputSchema.safeParse({ position: 2 }).success).toBe(true);
    expect(noteDbRowUpdateInputSchema.safeParse({ values: { titulo: 'x' } }).success).toBe(true);
    expect(noteDbRowUpdateInputSchema.safeParse({}).success).toBe(false);
  });

  it('lista de linhas é paginada por cursor', () => {
    const row = {
      id: ID,
      pageId: OTHER_ID,
      blockId: ID,
      values: { titulo: 'Feito' },
      position: 0,
      createdAt: NOW,
      updatedAt: NOW,
    };
    expect(noteDbRowListSchema.safeParse({ items: [row], nextCursor: null }).success).toBe(true);
    expect(noteDbRowListSchema.safeParse({ items: [row] }).success).toBe(false);
  });

  it('parâmetros de rota exigem blockId e rowId válidos', () => {
    expect(noteDbBlockParamsSchema.safeParse({ id: ID, blockId: OTHER_ID }).success).toBe(true);
    expect(noteDbBlockParamsSchema.safeParse({ id: ID, blockId: 'bloco-1' }).success).toBe(false);
    expect(
      noteDbBlockParamsSchema.safeParse({ id: ID, blockId: OTHER_ID, rowId: ID }).success,
    ).toBe(false);
  });
});

describe('modelos: schemas da seção 5.4', () => {
  it('ref de modelo é b.<slug> ou UUID', () => {
    expect(noteTemplateRefSchema.safeParse('b.meeting').success).toBe(true);
    expect(noteTemplateRefSchema.safeParse('b.revisao_semanal').success).toBe(true);
    expect(noteTemplateRefSchema.safeParse(ID).success).toBe(true);
    expect(noteTemplateRefSchema.safeParse('meeting').success).toBe(false);
    expect(noteTemplateRefSchema.safeParse('b.').success).toBe(false);
    expect(noteTemplateRefSchema.safeParse('b.Meeting').success).toBe(false);
    expect(noteTemplateRefSchema.safeParse(ID.toUpperCase()).success).toBe(false);
    expect(noteTemplateRefSchema.safeParse(`b.${'a'.repeat(120)}`).success).toBe(false);
    expect(noteTemplateParamsSchema.safeParse({ ref: 'b.journal' }).success).toBe(true);
    expect(noteTemplateParamsSchema.safeParse({ ref: 'b.journal', extra: 1 }).success).toBe(false);
  });

  it('resumo, detalhe e lista de modelos', () => {
    const item = {
      ref: 'b.meeting',
      builtin: true,
      name: 'Reunião',
      description: 'Pauta e decisões',
      icon: '🗓️',
    };
    expect(noteTemplateSummarySchema.safeParse(item).success).toBe(true);
    expect(
      noteTemplateDetailSchema.safeParse({ ...item, doc: doc(paragraph('Pauta')) }).success,
    ).toBe(true);
    expect(
      noteTemplateListSchema.safeParse({
        items: Array.from({ length: MAX_OWN_TEMPLATES + 8 }, () => item),
      }).success,
    ).toBe(false);
    expect(noteTemplateListSchema.safeParse({ items: [item] }).success).toBe(true);
  });

  it('entrada de modelo exige nome, documento e recusa extra', () => {
    const valid = { name: 'Meu modelo', doc: doc(paragraph('x')) };
    expect(noteTemplateInputSchema.safeParse(valid).success).toBe(true);
    expect(noteTemplateInputSchema.safeParse({ ...valid, nameKey: 'x' }).success).toBe(false);
    expect(noteTemplateInputSchema.safeParse({ name: 'Meu modelo' }).success).toBe(false);
    expect(noteTemplateInputSchema.safeParse({ ...valid, description: '' }).success).toBe(true);
    expect(noteTemplateUpdateInputSchema.safeParse({ icon: null }).success).toBe(true);
    expect(noteTemplateUpdateInputSchema.safeParse({}).success).toBe(false);
    expect(noteTemplateUpdateInputSchema.safeParse({ name: 'x', builtin: true }).success).toBe(
      false,
    );
  });
});

/* ------------------------------------------------------------------------------------------------
 * Testes de contrato pedidos pela A3: extras, fileId, blockId, templateRef, baseRevision,
 * paginação e limites da 6.4.
 * ---------------------------------------------------------------------------------------------- */

describe('documento dentro do contrato de páginas', () => {
  it('recusa fileId malformado no bloco de imagem', () => {
    expect(
      pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(imageBlock(OTHER_ID)) }).success,
    ).toBe(true);
    expect(
      pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(imageBlock('nao-uuid')) })
        .success,
    ).toBe(false);
    expect(
      pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(imageBlock(ID.toUpperCase())) })
        .success,
    ).toBe(false);
  });

  it('recusa blockId ausente, fora do formato ou repetido', () => {
    const missing = { type: 'paragraph' };
    const malformed = { type: 'paragraph', attrs: { blockId: 'bloco-1' } };
    const repeated = uid();
    const duplicated = doc(
      { type: 'paragraph', attrs: { blockId: repeated } },
      { type: 'paragraph', attrs: { blockId: repeated } },
    );
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(missing) }).success).toBe(
      false,
    );
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(malformed) }).success).toBe(
      false,
    );
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: duplicated }).success).toBe(
      false,
    );
  });

  it('recusa documento com mais de 5 000 nós', () => {
    const blocks = Array.from({ length: 5_001 }, () => paragraph());
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(...blocks) }).success).toBe(
      false,
    );
  });

  it('recusa profundidade 9 e aceita profundidade 8', () => {
    let nested: JsonObject = paragraph('fundo');
    for (let level = 0; level < 7; level += 1) {
      nested = { type: 'blockquote', attrs: { blockId: uid() }, content: [nested] };
    }
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(nested) }).success).toBe(
      true,
    );
    const tooDeep = { type: 'blockquote', attrs: { blockId: uid() }, content: [nested] };
    expect(pageContentInputSchema.safeParse({ baseRevision: 1, doc: doc(tooDeep) }).success).toBe(
      false,
    );
  });
});

describe('paginação', () => {
  it('páginas: limite padrão 50, teto 100 e cursor opcional', () => {
    expect(pageListQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(pageListQuerySchema.parse({ limit: '25' })).toEqual({ limit: 25 });
    expect(pageListQuerySchema.parse({ parentId: ID }).limit).toBe(50);
    expect(pageListQuerySchema.safeParse({ limit: '0' }).success).toBe(false);
    expect(pageListQuerySchema.safeParse({ limit: '101' }).success).toBe(false);
    expect(pageListQuerySchema.safeParse({ cursor: 'a'.repeat(LIMITS.cursor + 1) }).success).toBe(
      false,
    );
    expect(pageListQuerySchema.safeParse({ limit: 50, extra: true }).success).toBe(false);
  });

  it('lixeira usa a mesma paginação e não aceita filtro', () => {
    expect(pageTrashQuerySchema.parse({})).toEqual({ limit: 50 });
    expect(pageTrashQuerySchema.safeParse({ parentId: ID }).success).toBe(false);
    expect(pageTrashQuerySchema.safeParse({ cursor: 'abc', limit: 10 }).success).toBe(true);
  });

  it('a paginação base continua igual', () => {
    expect(cursorQuerySchema.parse({})).toEqual({ limit: 50 });
  });
});

describe('limites da seção 6.4', () => {
  it('título 300 e ícone 64', () => {
    expect(pageCreateInputSchema.safeParse({ title: 'a'.repeat(LIMITS.pageTitle) }).success).toBe(
      true,
    );
    expect(
      pageCreateInputSchema.safeParse({ title: 'a'.repeat(LIMITS.pageTitle + 1) }).success,
    ).toBe(false);
    expect(pageCreateInputSchema.safeParse({ icon: 'a'.repeat(LIMITS.pageIcon) }).success).toBe(
      true,
    );
    expect(pageCreateInputSchema.safeParse({ icon: 'a'.repeat(LIMITS.pageIcon + 1) }).success).toBe(
      false,
    );
  });

  it('título não aceita quebra de linha', () => {
    expect(pageCreateInputSchema.safeParse({ title: 'a\nb' }).success).toBe(false);
    expect(pageUpdateInputSchema.safeParse({ title: 'a\rb' }).success).toBe(false);
  });

  it('rótulo de versão 120', () => {
    expect(
      pageVersionCreateInputSchema.safeParse({ label: 'a'.repeat(LIMITS.versionLabel) }).success,
    ).toBe(true);
    expect(
      pageVersionCreateInputSchema.safeParse({ label: 'a'.repeat(LIMITS.versionLabel + 1) })
        .success,
    ).toBe(false);
  });

  it('nome e descrição de modelo', () => {
    const valid = { name: 'a'.repeat(LIMITS.templateName), doc: doc(paragraph()) };
    expect(noteTemplateInputSchema.safeParse(valid).success).toBe(true);
    expect(
      noteTemplateInputSchema.safeParse({ ...valid, name: 'a'.repeat(LIMITS.templateName + 1) })
        .success,
    ).toBe(false);
    expect(
      noteTemplateInputSchema.safeParse({
        ...valid,
        description: 'a'.repeat(LIMITS.templateDescription),
      }).success,
    ).toBe(true);
    expect(
      noteTemplateInputSchema.safeParse({
        ...valid,
        description: 'a'.repeat(LIMITS.templateDescription + 1),
      }).success,
    ).toBe(false);
  });

  it('chave de campo 40, rótulo 120 e 50 opções de seleção', () => {
    const key = `a${'_'.repeat(LIMITS.dbFieldKey - 1)}`;
    expect(noteDbFieldInputSchema.safeParse(dbFieldInput({ key })).success).toBe(true);
    expect(noteDbFieldInputSchema.safeParse(dbFieldInput({ key: `${key}a` })).success).toBe(false);
    expect(
      noteDbFieldInputSchema.safeParse(dbFieldInput({ label: 'a'.repeat(LIMITS.dbFieldLabel) }))
        .success,
    ).toBe(true);
    expect(
      noteDbFieldInputSchema.safeParse(dbFieldInput({ label: 'a'.repeat(LIMITS.dbFieldLabel + 1) }))
        .success,
    ).toBe(false);
    const options = Array.from({ length: LIMITS.dbSelectOptions }, (_value, index) => ({
      id: `op_${index}`,
      label: `Opção ${index}`,
      color: null,
    }));
    expect(noteDbFieldInputSchema.safeParse(dbFieldInput({ options })).success).toBe(true);
    expect(
      noteDbFieldInputSchema.safeParse(
        dbFieldInput({
          options: [...options, { id: 'op_extra', label: 'Extra', color: null }],
        }),
      ).success,
    ).toBe(false);
  });

  it('ancestrais até 32', () => {
    const ancestor = { id: ID, title: 'Pasta', icon: null };
    const base = { ...summary(), doc: doc(paragraph()), revision: 1 };
    expect(
      pageDetailSchema.safeParse({
        ...base,
        ancestors: Array.from({ length: MAX_PAGE_DEPTH }, () => ancestor),
      }).success,
    ).toBe(true);
    expect(
      pageDetailSchema.safeParse({
        ...base,
        ancestors: Array.from({ length: MAX_PAGE_DEPTH + 1 }, () => ancestor),
      }).success,
    ).toBe(false);
  });
});

describe('erros específicos das rotas são representáveis', () => {
  it('cada status citado no contrato tem um código na lista', () => {
    const expected: ReadonlyMap<number, string> = new Map([
      [400, 'validation_error'],
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not_found'],
      [409, 'conflict'],
      [413, 'payload_too_large'],
      [423, 'locked'],
    ]);
    for (const [status, code] of expected) {
      const parsed = errorCodeSchema.safeParse(code);
      expect(parsed.success).toBe(true);
      expect(parsed.success ? ERROR_HTTP_STATUS[parsed.data] : 0).toBe(status);
    }
  });

  it('o envelope de erro continua validando', () => {
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: 'conflict', message: 'x' } }).success,
    ).toBe(true);
    expect(
      errorEnvelopeSchema.safeParse({ error: { code: 'revision_conflict', message: 'x' } }).success,
    ).toBe(false);
  });
});
