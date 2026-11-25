import { existsSync, mkdirSync, utimesSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { eq } from 'drizzle-orm';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { EditorBlock, EditorDoc, EditorInlineNode } from '@cupula/contracts';
import {
  attachments,
  files,
  jobs,
  links,
  newId,
  noteDbFields,
  noteDbRows,
  pageContents,
  pages,
} from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { builtinNoteTemplateDoc } from '../note-templates.ts';
import { blobRelativePath } from '../paths.ts';
import { Scheduler } from '../scheduler.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { createServices, JOB_KINDS, registerDefaultJobs } from './index.ts';
import type { Services } from './index.ts';

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);

const TRASH_RETENTION_AND_GRACE_MS = 31 * 24 * 60 * 60_000;

let env: OpenVault;
let handle: DatabaseHandle;
let ctx: Ctx;
let core: Core;
let services: Services;
let scheduler: Scheduler;

beforeEach(async () => {
  env = await openVault();
  ctx = env.ctx;
  handle = await rawHandle(env.dataDir);
  core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files')),
    filesKey: Buffer.alloc(32, 5),
    dbKey: Buffer.alloc(32, 6),
    logger: silentLogger,
    now: env.clock.now,
  });
  services = createServices(core);
  scheduler = new Scheduler(core);
  registerDefaultJobs(scheduler, core, services);
  core.db.delete(jobs).run();
  scheduler.ensureJob(ctx.userId, JOB_KINDS.notesPurgeDeleted, env.clock.now());
  scheduler.ensureJob(ctx.userId, JOB_KINDS.filesOrphans, env.clock.now());
});

afterEach(() => {
  handle.close();
  cleanup();
});

function paragraph(content: readonly EditorInlineNode[] = []): EditorBlock {
  return { type: 'paragraph', attrs: { blockId: newId() }, content };
}

function docWith(...blocks: readonly EditorBlock[]): EditorDoc {
  return { type: 'doc', attrs: { version: 1 }, content: blocks };
}

function docWithText(text: string): EditorDoc {
  return docWith(paragraph([{ type: 'text', text }]));
}

function wikilink(target: string): EditorInlineNode {
  return { type: 'wikilink', attrs: { target } };
}

function docWithWikilinks(...targets: readonly string[]): EditorDoc {
  return docWith(paragraph(targets.map((target) => wikilink(target))));
}

function docWithImageAndLinks(fileId: string, ...targets: readonly string[]): EditorDoc {
  return docWith(
    { type: 'imageBlock', attrs: { blockId: newId(), fileId } },
    paragraph(targets.map((target) => wikilink(target))),
  );
}

function save(pageId: string, baseRevision: number, doc: EditorDoc) {
  return services.pages.saveContent(ctx, pageId, { baseRevision, doc });
}

function blobPath(fileId: string): string {
  return path.join(env.dataDir, blobRelativePath(fileId));
}

function writeOrphanBlob(): string {
  const key = newId();
  const target = blobPath(key);
  mkdirSync(path.dirname(target), { recursive: true });
  writeFileSync(target, Buffer.from(`órfão ${key}`));
  const when = new Date(env.clock.now());
  utimesSync(target, when, when);
  return target;
}

describe('fluxo de integração das notas', () => {
  it('modelo, [[ ]], backlinks, rename, bloco, lixeira e as duas tarefas ponta a ponta', async () => {
    const meeting = services.pages.create(ctx, {
      title: 'Ata da reunião',
      templateRef: 'b.meeting',
    });
    expect(services.pages.get(ctx, meeting.id).doc).toEqual(builtinNoteTemplateDoc('b.meeting'));
    expect(services.noteTemplates.list(ctx).items.filter((item) => item.builtin)).toHaveLength(8);

    const source = services.pages.create(ctx, { title: 'Fonte' });
    save(source.id, 1, docWithWikilinks('Outra', 'Alvo futuro'));
    const firstOutgoing = services.pageLinks.outgoing(ctx, source.id, { limit: 50 }).items;
    expect(firstOutgoing.map((item) => [item.targetTitle, item.pending])).toEqual([
      ['Outra', true],
      ['Alvo futuro', true],
    ]);

    const other = services.pages.create(ctx, { title: 'Outra' });
    expect(services.pageLinks.backlinks(ctx, other.id, { limit: 50 }).items[0]).toMatchObject({
      pageId: source.id,
      targetId: other.id,
      pending: false,
    });

    const draft = services.pages.create(ctx, { title: 'Rascunho' });
    services.pages.update(ctx, draft.id, { title: 'Alvo futuro' });
    expect(services.pageLinks.backlinks(ctx, draft.id, { limit: 50 }).items[0]).toMatchObject({
      pageId: source.id,
      targetId: draft.id,
      pending: false,
    });

    services.pages.update(ctx, other.id, { title: 'Outra renomeada' });
    expect(services.pageLinks.backlinks(ctx, other.id, { limit: 50 }).items[0]).toMatchObject({
      pageId: source.id,
      targetId: other.id,
      pending: false,
    });

    const blockId = newId();
    const board = services.pages.create(ctx, {
      title: 'Quadro',
      doc: docWith({ type: 'databaseBlock', attrs: { blockId, view: 'table' } }),
    });
    services.noteDatabases.replaceFields(ctx, board.id, blockId, {
      fields: [{ key: 'nome', label: 'Nome', fieldType: 'text' }],
    });
    const row = services.noteDatabases.createRow(ctx, board.id, blockId, {
      values: { nome: 'Ana' },
    });
    save(board.id, 1, docWithText('o bloco saiu do documento'));
    expect(
      core.db.select().from(noteDbRows).where(eq(noteDbRows.id, row.id)).get()?.deletedAt,
    ).not.toBeNull();
    const retiredFields = core.db
      .select()
      .from(noteDbFields)
      .all()
      .filter((field) => field.pageId === board.id && field.blockId === blockId);
    expect(retiredFields).toHaveLength(1);
    expect(retiredFields.every((field) => field.deletedAt !== null)).toBe(true);

    const uploaded = await services.files.upload(ctx, { bytes: PNG, originalName: 'foto.png' });
    const photo = services.pages.create(ctx, { title: 'Com foto' });
    save(photo.id, 1, docWithImageAndLinks(uploaded.id, 'Fonte'));
    expect(existsSync(blobPath(uploaded.id))).toBe(true);
    expect(services.pageLinks.backlinks(ctx, source.id, { limit: 50 }).items[0]).toMatchObject({
      pageId: photo.id,
      pending: false,
    });

    for (const pageId of [board.id, photo.id, draft.id]) {
      services.pages.trash(ctx, pageId);
    }
    const orphan = writeOrphanBlob();

    const firstTick = await scheduler.tick();
    expect(firstTick.failed).toBe(0);
    expect(services.pages.listTrash(ctx, { limit: 50 }).items.map((item) => item.id)).toEqual(
      expect.arrayContaining([board.id, photo.id, draft.id]),
    );
    expect(existsSync(orphan)).toBe(true);
    expect(existsSync(blobPath(uploaded.id))).toBe(true);

    env.clock.advance(TRASH_RETENTION_AND_GRACE_MS);
    const secondTick = await scheduler.tick();
    expect(secondTick.failed).toBe(0);

    expect(
      core.db
        .select()
        .from(pages)
        .all()
        .filter((page) => [board.id, photo.id, draft.id].includes(page.id)),
    ).toEqual([]);
    expect(
      core.db
        .select()
        .from(pageContents)
        .all()
        .filter((content) => [board.id, photo.id].includes(content.pageId)),
    ).toEqual([]);
    expect(
      core.db
        .select()
        .from(attachments)
        .all()
        .filter((row) => row.entityId === photo.id),
    ).toEqual([]);
    expect(
      core.db
        .select()
        .from(links)
        .all()
        .filter((row) => row.sourceId === photo.id || row.targetId === photo.id),
    ).toEqual([]);

    expect(
      core.db
        .select()
        .from(files)
        .all()
        .filter((row) => row.id === uploaded.id),
    ).toEqual([]);
    expect(existsSync(blobPath(uploaded.id))).toBe(false);
    expect(existsSync(orphan)).toBe(false);

    expect(services.pages.get(ctx, source.id).title).toBe('Fonte');
    const lastOutgoing = services.pageLinks.outgoing(ctx, source.id, { limit: 50 }).items;
    expect(lastOutgoing.map((item) => [item.targetId, item.pending])).toEqual([[other.id, false]]);
    expect(services.pageLinks.backlinks(ctx, other.id, { limit: 50 }).items).toHaveLength(1);
  });
});
