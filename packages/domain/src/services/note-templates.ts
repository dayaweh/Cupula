import { and, asc, eq } from 'drizzle-orm';
import { editorDocSchema, MAX_OWN_TEMPLATES } from '@cupula/contracts';
import type {
  EditorDoc,
  NoteTemplateDetail,
  NoteTemplateInput,
  NoteTemplateList,
  NoteTemplateSummary,
  NoteTemplateUpdateInput,
  PageCreateInput,
  PageDetail,
} from '@cupula/contracts';
import { newId, noteTemplates, scoped, softDelete, tagNameKey, touch } from '@cupula/db';
import type { NoteTemplate as NoteTemplateRow } from '@cupula/db';
import type { Core } from '../core.ts';
import type { Ctx } from '../ctx.ts';
import {
  ConflictError,
  ForbiddenError,
  IntegrityError,
  isUniqueViolation,
  NotFoundError,
  ValidationError,
} from '../errors.ts';
import { BUILTIN_NOTE_TEMPLATES, findBuiltinNoteTemplate } from '../note-templates.ts';
import { assertBelowLimit, toJsonObject } from '../registry.ts';
import { assertDocumentFileRefs } from './pages-content.ts';

const DUPLICATE_MESSAGE = 'Já existe um modelo com esse nome.';
const MISSING_MESSAGE = 'Modelo não encontrado.';
const BUILTIN_MESSAGE = 'Modelos embutidos não podem ser alterados. Duplique para editar.';

export interface PageCreator {
  create(ctx: Ctx, input: PageCreateInput): PageDetail;
}

export interface PageFromTemplateInput {
  readonly title?: string | undefined;
  readonly parentId?: string | null | undefined;
  readonly position?: number | undefined;
  readonly icon?: string | null | undefined;
  readonly inbox?: boolean | undefined;
}

export interface NoteTemplatesService {
  list(ctx: Ctx): NoteTemplateList;
  get(ctx: Ctx, ref: string): NoteTemplateDetail;
  create(ctx: Ctx, input: NoteTemplateInput): NoteTemplateSummary;
  update(ctx: Ctx, ref: string, input: NoteTemplateUpdateInput): NoteTemplateSummary;
  delete(ctx: Ctx, ref: string): void;
  createPage(ctx: Ctx, ref: string, input?: PageFromTemplateInput): PageDetail;
}

function parseDoc(value: unknown): EditorDoc {
  const parsed = editorDocSchema.safeParse(value);
  if (!parsed.success) {
    throw new ValidationError(parsed.error.issues[0]?.message ?? 'Documento do modelo inválido.');
  }
  return parsed.data;
}

function toSummary(row: NoteTemplateRow): NoteTemplateSummary {
  return {
    ref: row.id,
    builtin: false,
    name: row.name,
    description: row.description,
    icon: row.icon,
  };
}

export function createNoteTemplatesService(core: Core, pages: PageCreator): NoteTemplatesService {
  const { db } = core;

  function findOwn(ctx: Ctx, ref: string): NoteTemplateRow {
    const row = db
      .select()
      .from(noteTemplates)
      .where(and(scoped(noteTemplates, ctx.userId), eq(noteTemplates.id, ref)))
      .get();
    if (row === undefined) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    return row;
  }

  function assertNameFree(ctx: Ctx, nameKey: string, exceptId?: string): void {
    const clash = db
      .select({ id: noteTemplates.id })
      .from(noteTemplates)
      .where(and(scoped(noteTemplates, ctx.userId), eq(noteTemplates.nameKey, nameKey)))
      .get();
    if (clash !== undefined && clash.id !== exceptId) {
      throw new ConflictError(DUPLICATE_MESSAGE);
    }
  }

  function getDetail(ctx: Ctx, ref: string): NoteTemplateDetail {
    const builtin = findBuiltinNoteTemplate(ref);
    if (builtin !== null) {
      return {
        ref: builtin.ref,
        builtin: true,
        name: builtin.name,
        description: builtin.description,
        icon: builtin.icon,
        doc: parseDoc(builtin.doc),
      };
    }
    if (ref.startsWith('b.')) {
      throw new NotFoundError(MISSING_MESSAGE);
    }
    const row = findOwn(ctx, ref);
    const parsed = editorDocSchema.safeParse(row.contentJson);
    if (!parsed.success) {
      throw new IntegrityError('O conteúdo do modelo está corrompido.');
    }
    return { ...toSummary(row), doc: parsed.data };
  }

  function guardDuplicate<T>(run: () => T): T {
    try {
      return run();
    } catch (error) {
      if (error instanceof ConflictError) {
        throw error;
      }
      if (isUniqueViolation(error)) {
        throw new ConflictError(DUPLICATE_MESSAGE);
      }
      throw error;
    }
  }

  return {
    list(ctx) {
      const own = db
        .select()
        .from(noteTemplates)
        .where(scoped(noteTemplates, ctx.userId))
        .orderBy(asc(noteTemplates.nameKey), asc(noteTemplates.id))
        .all();
      return {
        items: [
          ...BUILTIN_NOTE_TEMPLATES.map((template) => ({
            ref: template.ref,
            builtin: true,
            name: template.name,
            description: template.description,
            icon: template.icon,
          })),
          ...own.map(toSummary),
        ],
      };
    },

    get(ctx, ref) {
      return getDetail(ctx, ref);
    },

    create(ctx, input) {
      const id = newId();
      const doc = parseDoc(input.doc);
      assertDocumentFileRefs(db, ctx.userId, doc);
      const nameKey = tagNameKey(input.name);
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          { action: 'create', entityType: 'note_template', entityId: id, summary: 'Modelo criado' },
          () => {
            assertNameFree(ctx, nameKey);
            assertBelowLimit(
              db,
              noteTemplates,
              ctx.userId,
              MAX_OWN_TEMPLATES,
              'Limite de modelos atingido.',
            );
            const now = ctx.now();
            db.insert(noteTemplates)
              .values({
                id,
                userId: ctx.userId,
                createdAt: now,
                updatedAt: now,
                name: input.name,
                nameKey,
                description: input.description ?? '',
                icon: input.icon ?? null,
                contentJson: toJsonObject(doc),
              })
              .run();
            return toSummary(findOwn(ctx, id));
          },
        ),
      );
    },

    update(ctx, ref, input) {
      const builtin = findBuiltinNoteTemplate(ref);
      if (builtin !== null) {
        throw new ForbiddenError(BUILTIN_MESSAGE);
      }
      if (ref.startsWith('b.')) {
        throw new NotFoundError(MISSING_MESSAGE);
      }
      const doc = input.doc === undefined ? undefined : parseDoc(input.doc);
      if (doc !== undefined) {
        assertDocumentFileRefs(db, ctx.userId, doc);
      }
      return guardDuplicate(() =>
        core.mutate(
          ctx,
          {
            action: 'update',
            entityType: 'note_template',
            entityId: ref,
            summary: 'Modelo alterado',
            ...(doc === undefined ? {} : { undoable: false }),
          },
          () => {
            const row = findOwn(ctx, ref);
            const name = input.name ?? row.name;
            const nameKey = tagNameKey(name);
            assertNameFree(ctx, nameKey, row.id);
            db.update(noteTemplates)
              .set({
                name,
                nameKey,
                ...(input.description === undefined ? {} : { description: input.description }),
                ...(input.icon === undefined ? {} : { icon: input.icon }),
                ...(doc === undefined ? {} : { contentJson: toJsonObject(doc) }),
                ...touch(ctx.now()),
              })
              .where(and(eq(noteTemplates.userId, ctx.userId), eq(noteTemplates.id, ref)))
              .run();
            return toSummary(findOwn(ctx, ref));
          },
        ),
      );
    },

    delete(ctx, ref) {
      const builtin = findBuiltinNoteTemplate(ref);
      if (builtin !== null) {
        throw new ForbiddenError(BUILTIN_MESSAGE);
      }
      if (ref.startsWith('b.')) {
        throw new NotFoundError(MISSING_MESSAGE);
      }
      core.mutate(
        ctx,
        {
          action: 'delete',
          entityType: 'note_template',
          entityId: ref,
          summary: 'Modelo excluído',
        },
        () => {
          findOwn(ctx, ref);
          db.update(noteTemplates)
            .set(softDelete(ctx.now()))
            .where(and(scoped(noteTemplates, ctx.userId), eq(noteTemplates.id, ref)))
            .run();
        },
      );
    },

    createPage(ctx, ref, input = {}) {
      const detail = getDetail(ctx, ref);
      return pages.create(ctx, {
        title: input.title ?? detail.name,
        doc: detail.doc,
        ...(input.parentId === undefined ? {} : { parentId: input.parentId }),
        ...(input.position === undefined ? {} : { position: input.position }),
        ...(input.inbox === undefined ? {} : { inbox: input.inbox }),
        icon: input.icon === undefined ? detail.icon : input.icon,
      });
    },
  };
}
