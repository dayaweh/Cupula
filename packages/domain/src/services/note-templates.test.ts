import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { MAX_OWN_TEMPLATES } from '@cupula/contracts';
import type { EditorBlock, EditorDoc } from '@cupula/contracts';
import { activityLog, newId, noteTemplates, tagNameKey, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, ForbiddenError, NotFoundError, ValidationError } from '../errors.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createNoteTemplatesService } from './note-templates.ts';
import type { NoteTemplatesService } from './note-templates.ts';
import { createPagesService } from './pages.ts';
import type { PagesService } from './pages.ts';

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let pages: PagesService;
let templates: NoteTemplatesService;

const BUILTIN_NAMES = [
  'Reunião',
  'Projeto',
  'Viagem',
  'Planejamento do mês',
  'Revisão semanal',
  'Diário',
  'Leitura',
  'Sonho',
];

function docWithText(value: string): EditorDoc {
  return {
    type: 'doc',
    attrs: { version: 1 },
    content: [
      {
        type: 'paragraph',
        attrs: { blockId: newId() },
        content: [{ type: 'text', text: value }],
      },
    ],
  };
}

function docWithImages(fileIds: readonly string[]): EditorDoc {
  const content: EditorBlock[] = fileIds.map((fileId) => ({
    type: 'imageBlock',
    attrs: { blockId: newId(), fileId },
  }));
  return { type: 'doc', attrs: { version: 1 }, content };
}

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-modelos-teste')),
    filesKey: Buffer.alloc(32, 1),
    dbKey: Buffer.alloc(32, 2),
    logger: silentLogger,
    now: env.clock.now,
  });
  pages = createPagesService(core);
  templates = createNoteTemplatesService(core, pages);
});

afterEach(() => {
  handle.close();
  cleanup();
});

function seedTemplates(count: number): void {
  const now = env.clock.now();
  for (let index = 0; index < count; index += 1) {
    const name = `Semente ${index}`;
    handle.db
      .insert(noteTemplates)
      .values({
        id: newId(),
        userId: ctx.userId,
        createdAt: now,
        updatedAt: now,
        name,
        nameKey: tagNameKey(name),
        description: '',
        contentJson: { type: 'doc', attrs: { version: 1 }, content: [] },
      })
      .run();
  }
}

describe('catálogo de modelos', () => {
  it('lista os oito embutidos na ordem do contrato e depois os próprios', () => {
    const list = templates.list(ctx);
    expect(list.items).toHaveLength(8);
    expect(list.items.map((item) => item.ref)).toEqual([
      'b.meeting',
      'b.project',
      'b.trip',
      'b.month',
      'b.weekly',
      'b.journal',
      'b.reading',
      'b.dream',
    ]);
    expect(list.items.map((item) => item.name)).toEqual(BUILTIN_NAMES);
    expect(list.items.every((item) => item.builtin)).toBe(true);
    expect(list.items.every((item) => item.description.length > 0)).toBe(true);

    const created = templates.create(ctx, {
      name: 'Rascunho',
      description: 'Meu modelo',
      icon: '📝',
      doc: docWithText('Rascunho do modelo'),
    });
    const withOwn = templates.list(ctx).items;
    expect(withOwn).toHaveLength(9);
    expect(withOwn.at(-1)).toEqual({
      ref: created.ref,
      builtin: false,
      name: 'Rascunho',
      description: 'Meu modelo',
      icon: '📝',
    });
  });

  it('devolve o detalhe do embutido e do próprio, com 404 para ref desconhecido', () => {
    const detail = templates.get(ctx, 'b.meeting');
    expect(detail).toMatchObject({ ref: 'b.meeting', builtin: true, name: 'Reunião' });
    expect(detail.doc).toEqual(builtinNoteTemplateDoc('b.meeting'));

    expect(() => templates.get(ctx, 'b.reuniao')).toThrow(NotFoundError);
    expect(() => templates.get(ctx, 'b.nao_existe')).toThrow(NotFoundError);
    expect(() => templates.get(ctx, newId())).toThrow(NotFoundError);
  });

  it('embutido não pode ser editado nem apagado; a saída é duplicar', () => {
    expect(() => templates.update(ctx, 'b.meeting', { name: 'Outra coisa' })).toThrow(
      ForbiddenError,
    );
    expect(() => templates.update(ctx, 'b.reuniao', { name: 'Outra coisa' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      templates.delete(ctx, 'b.reading');
    }).toThrow(ForbiddenError);
    expect(() => {
      templates.delete(ctx, 'b.nada');
    }).toThrow(NotFoundError);
  });
});

describe('modelos próprios', () => {
  it('cria, lê, edita e apaga um modelo próprio', () => {
    const first = docWithText('Primeira versão');
    const created = templates.create(ctx, {
      name: 'Meu processo',
      description: 'Passo a passo',
      icon: '🧭',
      doc: first,
    });
    expect(created.builtin).toBe(false);
    expect(templates.get(ctx, created.ref).doc).toEqual(first);

    const second = docWithText('Segunda versão');
    const updated = templates.update(ctx, created.ref, {
      name: 'Meu processo revisado',
      description: 'Passo a passo novo',
      icon: null,
      doc: second,
    });
    expect(updated).toMatchObject({
      ref: created.ref,
      name: 'Meu processo revisado',
      description: 'Passo a passo novo',
      icon: null,
    });
    expect(templates.get(ctx, created.ref).doc).toEqual(second);

    templates.delete(ctx, created.ref);
    expect(() => templates.get(ctx, created.ref)).toThrow(NotFoundError);
    expect(templates.list(ctx).items).toHaveLength(8);

    const again = templates.create(ctx, {
      name: 'Meu processo',
      doc: docWithText('De novo'),
    });
    expect(templates.get(ctx, again.ref).name).toBe('Meu processo');
  });

  it('o histórico não guarda o documento do modelo, só tamanho e hash (SEG-1-01)', () => {
    const firstMarker = 'CONTEUDO-DO-MODELO-QUE-NAO-PODE-VAZAR';
    const secondMarker = 'CONTEUDO-NOVO-QUE-TAMBEM-NAO-PODE-VAZAR';
    const created = templates.create(ctx, {
      name: 'Diário privado',
      doc: docWithText(firstMarker),
    });
    templates.update(ctx, created.ref, { doc: docWithText(secondMarker) });
    templates.delete(ctx, created.ref);

    const entries = handle.db.select().from(activityLog).all();
    const serialized = JSON.stringify(entries);
    expect(serialized).not.toContain(firstMarker);
    expect(serialized).not.toContain(secondMarker);

    const createEntry = entries.find(
      (entry) => entry.entityId === created.ref && entry.action === 'create',
    );
    expect(createEntry?.afterJson).not.toHaveProperty('contentJson');
    expect(createEntry?.afterJson?.['contentJsonSha256']).toMatch(/^[0-9a-f]{64}$/);
    expect(createEntry?.afterJson?.['contentJsonBytes']).toBeGreaterThan(0);

    const updateEntry = entries.find(
      (entry) => entry.entityId === created.ref && entry.action === 'update',
    );
    expect(updateEntry?.undoable).toBe(false);
  });

  it('nome é único por usuário, sem diferenciar caixa nem acento', () => {
    templates.create(ctx, { name: 'Reunião semanal', doc: docWithText('a') });
    expect(() => templates.create(ctx, { name: 'reuniao semanal', doc: docWithText('b') })).toThrow(
      ConflictError,
    );

    const other = templates.create(ctx, { name: 'Outro', doc: docWithText('c') });
    expect(() => templates.update(ctx, other.ref, { name: 'REUNIÃO SEMANAL' })).toThrow(
      ConflictError,
    );
  });

  it('recusa documento inválido pelo editorDocSchema', () => {
    const empty: EditorDoc = { type: 'doc', attrs: { version: 1 }, content: [] };
    expect(() => templates.create(ctx, { name: 'Vazio', doc: empty })).toThrow(ValidationError);

    const created = templates.create(ctx, { name: 'Bom', doc: docWithText('ok') });
    expect(() => templates.update(ctx, created.ref, { doc: empty })).toThrow(ValidationError);
  });

  it('respeita o teto de 100 modelos próprios', () => {
    seedTemplates(MAX_OWN_TEMPLATES);
    expect(() => templates.create(ctx, { name: 'Excedente', doc: docWithText('x') })).toThrow(
      ConflictError,
    );
    expect(templates.list(ctx).items).toHaveLength(MAX_OWN_TEMPLATES + 8);
  });

  it('isola modelos por usuário', () => {
    const otherUser = newId();
    handle.db
      .insert(users)
      .values({
        id: otherUser,
        displayName: 'Outra pessoa',
        createdAt: env.clock.now(),
        updatedAt: env.clock.now(),
      })
      .run();
    const otherCtx: Ctx = {
      userId: otherUser,
      actor: { type: 'user', id: otherUser },
      requestId: 'req-modelos-outro',
      now: env.clock.now,
    };

    const mine = templates.create(ctx, { name: 'Só meu', doc: docWithText('segredo') });
    expect(templates.list(otherCtx).items).toHaveLength(8);
    expect(() => templates.get(otherCtx, mine.ref)).toThrow(NotFoundError);
    expect(() => {
      templates.delete(otherCtx, mine.ref);
    }).toThrow(NotFoundError);
    expect(templates.get(ctx, mine.ref).name).toBe('Só meu');
  });
});

describe('anexos do documento na criação (SEG-1-03)', () => {
  it('modelo e página criados com documento recusam fileId inexistente', () => {
    const missing = newId();
    expect(() =>
      templates.create(ctx, { name: 'Com anexo', doc: docWithImages([missing]) }),
    ).toThrow(NotFoundError);
    expect(() => pages.create(ctx, { title: 'Com anexo', doc: docWithImages([missing]) })).toThrow(
      NotFoundError,
    );
  });

  it('modelo e página respeitam o teto de 200 anexos', () => {
    const fileIds = Array.from({ length: 201 }, () => newId());
    expect(() =>
      templates.create(ctx, { name: 'Anexos demais', doc: docWithImages(fileIds) }),
    ).toThrow(ConflictError);
    expect(() =>
      pages.create(ctx, { title: 'Anexos demais', doc: docWithImages(fileIds) }),
    ).toThrow(ConflictError);
  });

  it('PATCH de modelo valida o documento novo pelo mesmo caminho', () => {
    const original = docWithText('ok');
    const created = templates.create(ctx, { name: 'Sem anexo', doc: original });
    expect(() => templates.update(ctx, created.ref, { doc: docWithImages([newId()]) })).toThrow(
      NotFoundError,
    );
    expect(templates.get(ctx, created.ref).doc).toEqual(original);
  });
});

describe('usar modelo', () => {
  it('o modelo "Sonho" traz Por que eu quero, Como vai ser e Primeiros passos', () => {
    const detail = templates.get(ctx, 'b.dream');
    expect(detail).toMatchObject({ ref: 'b.dream', builtin: true, name: 'Sonho' });

    const headings = detail.doc.content
      .flatMap((block) => (block.type === 'heading' ? [block.content?.[0]] : []))
      .map((node) => (node?.type === 'text' ? node.text : ''));
    expect(headings).toEqual(['Por que eu quero', 'Como vai ser', 'Primeiros passos']);

    const page = templates.createPage(ctx, 'b.dream');
    expect(page.title).toBe('Sonho');
    expect(page.doc).toEqual(builtinNoteTemplateDoc('b.dream'));
  });

  it('cria página a partir de embutido e de próprio', () => {
    const builtinPage = templates.createPage(ctx, 'b.project');
    expect(builtinPage.title).toBe('Projeto');
    expect(builtinPage.doc).toEqual(builtinNoteTemplateDoc('b.project'));
    expect(builtinPage.parentId).toBeNull();

    const own = templates.create(ctx, {
      name: 'Checklist de casa',
      doc: docWithText('Tarefas da casa'),
    });
    const ownPage = templates.createPage(ctx, own.ref, {
      title: 'Casa em ordem',
      icon: '🏠',
    });
    expect(ownPage).toMatchObject({ title: 'Casa em ordem', icon: '🏠' });
    expect(ownPage.doc).toEqual(templates.get(ctx, own.ref).doc);

    const inboxed = templates.createPage(ctx, 'b.trip', { inbox: true, parentId: ownPage.id });
    expect(inboxed).toMatchObject({ parentId: null, inboxedAt: env.clock.now() });

    expect(() => templates.createPage(ctx, 'b.nada')).toThrow(NotFoundError);
    expect(() => templates.createPage(ctx, newId())).toThrow(NotFoundError);
  });

  it('o catálogo embutido fica instalado no PagesService', () => {
    const page = pages.create(ctx, { templateRef: 'b.reading' });
    expect(pages.get(ctx, page.id).doc).toEqual(builtinNoteTemplateDoc('b.reading'));
    expect(() => pages.create(ctx, { templateRef: 'b.reuniao' })).toThrow(NotFoundError);
  });
});
