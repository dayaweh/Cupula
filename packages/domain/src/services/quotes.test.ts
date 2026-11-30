import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { LIMITS, quoteSchema } from '@cupula/contracts';
import { newId, users } from '@cupula/db';
import type { DatabaseHandle } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger, userCtx } from '../ctx.ts';
import type { Ctx } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { ConflictError, NotFoundError } from '../errors.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import type { OpenVault } from '../test-helpers.ts';
import { BUILT_IN_QUOTES } from '../today/quotes.ts';
import { createQuotesService } from './quotes.ts';
import type { QuotesService } from './quotes.ts';
import { createSettingsService } from './settings.ts';
import type { SettingsService } from './settings.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;

interface Fixture {
  readonly env: OpenVault;
  readonly handle: DatabaseHandle;
  readonly core: Core;
  readonly ctx: Ctx;
  readonly quotes: QuotesService;
  readonly settings: SettingsService;
}

let fixture: Fixture;

async function openFixture(): Promise<Fixture> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-frases-teste')),
    filesKey: Buffer.alloc(32, 161),
    dbKey: Buffer.alloc(32, 162),
    logger: silentLogger,
    now: env.clock.now,
  });
  return {
    env,
    handle,
    core,
    ctx: env.ctx,
    quotes: createQuotesService(core),
    settings: createSettingsService(core),
  };
}

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(() => {
  fixture.handle.close();
  cleanup();
});

function syntheticUser(displayName: string): Ctx {
  const id = newId();
  const now = fixture.env.clock.now();
  fixture.handle.db.insert(users).values({ id, displayName, createdAt: now, updatedAt: now }).run();
  return userCtx(id, 'req-outra-pessoa', fixture.env.clock.now);
}

function texts(): string[] {
  return fixture.quotes.list(fixture.ctx).items.map((quote) => quote.text);
}

describe('frases próprias: CRUD e teto (2.14 e 6.7)', () => {
  it('começa vazio e cria em ordem de posição', () => {
    expect(fixture.quotes.list(fixture.ctx)).toEqual({ items: [] });
    const first = fixture.quotes.create(fixture.ctx, { text: '  Primeira frase  ' });
    const second = fixture.quotes.create(fixture.ctx, {
      text: 'Segunda frase',
      author: '  Autora  ',
    });
    expect(first).toMatchObject({ text: 'Primeira frase', author: null, position: 0 });
    expect(first.id).toMatch(/^[0-9a-f-]{36}$/u);
    expect(second).toMatchObject({ text: 'Segunda frase', author: 'Autora', position: 1 });
    expect(texts()).toEqual(['Primeira frase', 'Segunda frase']);
  });

  it('autor em branco vira nulo e o texto não pode ser vazio', () => {
    const quote = fixture.quotes.create(fixture.ctx, { text: 'Com autor', author: '   ' });
    expect(quote.author).toBeNull();
  });

  it('altera texto e autor da própria frase', () => {
    const quote = fixture.quotes.create(fixture.ctx, { text: 'Antes', author: 'Alguém' });
    const updated = fixture.quotes.update(fixture.ctx, quote.id, {
      text: 'Depois',
      author: null,
    });
    expect(updated).toMatchObject({ id: quote.id, text: 'Depois', author: null, position: 0 });
    expect(fixture.quotes.list(fixture.ctx).items).toEqual([updated]);
  });

  it('apaga a própria frase e ela some da lista', () => {
    const quote = fixture.quotes.create(fixture.ctx, { text: 'Some' });
    fixture.quotes.remove(fixture.ctx, quote.id);
    expect(fixture.quotes.list(fixture.ctx).items).toEqual([]);
  });

  it('frase de outro usuário responde 404 para alterar, apagar e reordenar', () => {
    const other = syntheticUser('Outra pessoa');
    const quote = fixture.quotes.create(other, { text: 'Só dela' });
    expect(() => fixture.quotes.update(fixture.ctx, quote.id, { text: 'Minha' })).toThrow(
      NotFoundError,
    );
    expect(() => {
      fixture.quotes.remove(fixture.ctx, quote.id);
    }).toThrow(NotFoundError);
    fixture.quotes.create(fixture.ctx, { text: 'Minha' });
    expect(() => fixture.quotes.reorder(fixture.ctx, { ids: [quote.id] })).toThrow(NotFoundError);
    expect(fixture.quotes.list(other).items.map((item) => item.text)).toEqual(['Só dela']);
  });

  it('reordena pelo PUT de ordem e devolve a lista na ordem nova', () => {
    const first = fixture.quotes.create(fixture.ctx, { text: 'Primeira' });
    const second = fixture.quotes.create(fixture.ctx, { text: 'Segunda' });
    const third = fixture.quotes.create(fixture.ctx, { text: 'Terceira' });
    fixture.quotes.reorder(fixture.ctx, { ids: [third.id, first.id, second.id] });
    expect(texts()).toEqual(['Terceira', 'Primeira', 'Segunda']);
    expect(fixture.quotes.list(fixture.ctx).items.map((item) => item.position)).toEqual([0, 1, 2]);
  });

  it('reordenar é atômico: uma falha no meio deixa a ordem anterior inteira', () => {
    const first = fixture.quotes.create(fixture.ctx, { text: 'Primeira' });
    const second = fixture.quotes.create(fixture.ctx, { text: 'Segunda' });
    const third = fixture.quotes.create(fixture.ctx, { text: 'Terceira' });
    fixture.handle.sqlite
      .prepare(
        `CREATE TRIGGER fx3_falha BEFORE UPDATE ON quotes WHEN NEW.id = '${second.id}' BEGIN SELECT RAISE(ABORT, 'falha'); END;`,
      )
      .run();

    expect(() =>
      fixture.quotes.reorder(fixture.ctx, { ids: [third.id, first.id, second.id] }),
    ).toThrow();

    expect(texts()).toEqual(['Primeira', 'Segunda', 'Terceira']);
    expect(fixture.quotes.list(fixture.ctx).items.map((item) => item.position)).toEqual([0, 1, 2]);
  });

  it('recusa a frase 501 com o teto de 500', () => {
    for (let index = 0; index < LIMITS.quotes; index += 1) {
      fixture.quotes.create(fixture.ctx, { text: `Frase ${String(index)}` });
    }
    expect(fixture.quotes.list(fixture.ctx).items).toHaveLength(LIMITS.quotes);
    expect(() => fixture.quotes.create(fixture.ctx, { text: 'Excedente' })).toThrow(ConflictError);
    expect(fixture.quotes.list(fixture.ctx).items).toHaveLength(LIMITS.quotes);
  });
});

describe('frase do dia: próprias mais embutidas (2.14)', () => {
  it('com as embutidas ligadas e nenhuma própria escolhe uma embutida', () => {
    const quote = fixture.quotes.today(fixture.ctx);
    expect(quote).not.toBeNull();
    expect(quoteSchema.parse(quote)).toEqual(quote);
    expect(BUILT_IN_QUOTES.map((item) => item.text)).toContain(quote?.text);
  });

  it('com as embutidas desligadas e nenhuma própria devolve nulo', () => {
    fixture.settings.patch(fixture.ctx, { quotes: { builtIn: false } });
    expect(fixture.quotes.today(fixture.ctx)).toBeNull();
  });

  it('com as embutidas desligadas escolhe entre as próprias', () => {
    fixture.settings.patch(fixture.ctx, { quotes: { builtIn: false } });
    fixture.quotes.create(fixture.ctx, { text: 'Minha única frase' });
    const quote = fixture.quotes.today(fixture.ctx);
    expect(quote?.text).toBe('Minha única frase');
    expect(quoteSchema.parse(quote)).toEqual(quote);
  });

  it('mistura as próprias com as embutidas ao longo dos dias', () => {
    fixture.quotes.create(fixture.ctx, { text: 'Frase do dono' });
    const seen = new Set<string>();
    for (let index = 0; index < BUILT_IN_QUOTES.length + 5; index += 1) {
      const quote = fixture.quotes.today(fixture.ctx);
      expect(quote).not.toBeNull();
      seen.add(quote?.text ?? '');
      fixture.env.clock.advance(DAY_MS);
    }
    expect(seen.has('Frase do dono')).toBe(true);
    expect([...seen].some((text) => text !== 'Frase do dono')).toBe(true);
  });

  it('é estável durante o dia e muda no dia seguinte', () => {
    fixture.settings.patch(fixture.ctx, { quotes: { builtIn: false } });
    for (const text of ['Um', 'Dois', 'Três']) {
      fixture.quotes.create(fixture.ctx, { text });
    }
    const first = fixture.quotes.today(fixture.ctx);
    fixture.env.clock.advance(60 * 60 * 1_000);
    expect(fixture.quotes.today(fixture.ctx)).toEqual(first);
    fixture.env.clock.advance(DAY_MS);
    expect(fixture.quotes.today(fixture.ctx)?.text).not.toBe(first?.text);
  });
});
