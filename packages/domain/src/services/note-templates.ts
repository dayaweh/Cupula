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

/**
 * `NoteTemplatesService` (contrato da fase 1, seções 2.12, 4.6, 5.4 e 9.2 B5).
 *
 * Embutidos não estão no banco: vêm de `note-templates.ts` e não podem ser editados nem
 * apagados (para mudar, a pessoa duplica). Próprios vivem em `note_templates` e seguem o CRUD
 * normal: nome normalizado único por usuário, teto de 100 e conteúdo validado pelo
 * `editorDocSchema` — a mesma fronteira de confiança do conteúdo de página.
 */

const DUPLICATE_MESSAGE = 'Já existe um modelo com esse nome.';
const MISSING_MESSAGE = 'Modelo não encontrado.';
const BUILTIN_MESSAGE = 'Modelos embutidos não podem ser alterados. Duplique para editar.';

/** O que o serviço precisa do `PagesService`: "usar modelo" é criar página (seção 2.12). */
export interface PageCreator {
  create(ctx: Ctx, input: PageCreateInput): PageDetail;
}

/** Campos de "usar modelo"; o resto vai para o `POST /pages` como está. */
export interface PageFromTemplateInput {
  readonly title?: string | undefined;
  readonly parentId?: string | null | undefined;
  readonly position?: number | undefined;
  readonly icon?: string | null | undefined;
  readonly inbox?: boolean | undefined;
}

export interface NoteTemplatesService {
  /** Embutidos (na ordem fixa do contrato) + próprios vivos. */
  list(ctx: Ctx): NoteTemplateList;
  /** `b.<slug>` ou id de modelo próprio. */
  get(ctx: Ctx, ref: string): NoteTemplateDetail;
  create(ctx: Ctx, input: NoteTemplateInput): NoteTemplateSummary;
  update(ctx: Ctx, ref: string, input: NoteTemplateUpdateInput): NoteTemplateSummary;
  delete(ctx: Ctx, ref: string): void;
  /** "Usar modelo": cria a página com o documento do modelo, via `PagesService`. */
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
        // Cópia validada: o catálogo é constante e não pode ser mutado por quem consome.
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

  /** A mensagem de duplicidade vem do índice único quando a corrida vence a checagem. */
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
      // Mesmo caminho do `saveContent` (SEG-1-03): dono dos anexos e teto de 200.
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
            // O documento não entra no retrato (SEG-1-01), então trocar só o conteúdo não
            // pode ser desfeito: sem o retrato, o desfazer devolveria metadados e deixaria
            // o documento novo no lugar.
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
