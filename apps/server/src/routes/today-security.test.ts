import { readFileSync } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { afterEach, describe, expect, it } from 'vitest';
import { Core, ExternalError, createCupula, createRegistry, silentLogger } from '@cupula/domain';
import { createOpenMeteoWeatherClient } from '../../../../packages/domain/src/external/open-meteo.ts';
import { cupolaMembers, newId, sessions, users } from '@cupula/db';
import { DiskFileStore } from '@cupula/storage';
import { createServices } from '../../../../packages/domain/src/services/index.ts';
import {
  TEST_KDF,
  cleanup as cleanupDomain,
  createClock,
  openVault,
  rawHandle,
  tempDir,
} from '../../../../packages/domain/src/test-helpers.ts';
import type { OpenVault } from '../../../../packages/domain/src/test-helpers.ts';
import { deriveSubkey, parseKeystore, unlockKeystore, zeroize } from '@cupula/crypto';
import {
  createFakeWeatherClient,
  type FakeWeatherClient,
} from '../../../../packages/domain/src/test-support/weather-fake.ts';
import { createApp } from '../app.ts';
import type { App } from '../env.ts';
import {
  API,
  PASSWORD,
  PORT,
  call,
  cleanup,
  readError,
  readItems,
  readJson,
  text,
} from '../test-helpers.ts';
import { SESSION_COOKIE } from '../session.ts';

interface SecurityHarness {
  readonly env: OpenVault;
  readonly core: Core;
  readonly app: App;
  readonly cookie: string;
  readonly weather: FakeWeatherClient;
  close(): void;
}

let harness: SecurityHarness | undefined;

function current(): SecurityHarness {
  if (harness === undefined) {
    throw new Error('faltou o cenário');
  }
  return harness;
}

async function dbKeyOf(dataDir: string): Promise<Buffer> {
  const keystore = parseKeystore(
    JSON.parse(readFileSync(path.join(dataDir, 'keystore.json'), 'utf8')),
    { allowWeakKdfForTests: true },
  );
  const masterKey = await unlockKeystore(keystore, PASSWORD, { allowWeakKdfForTests: true });
  try {
    return deriveSubkey(masterKey, 'db');
  } finally {
    zeroize(masterKey);
  }
}

async function openHarness(): Promise<SecurityHarness> {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const weather = createFakeWeatherClient();
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-today-security-test')),
    filesKey: Buffer.alloc(32, 89),
    dbKey: await dbKeyOf(env.dataDir),
    logger: silentLogger,
    now: env.clock.now,
  });
  const services = createServices(core, { external: { weather: weather.client } });
  Object.defineProperty(env.vault, 'services', { value: services, configurable: true });
  const app = createApp({
    vault: env.vault,
    port: PORT,
    logger: { info: () => undefined, warn: () => undefined, error: () => undefined },
    version: '9.9.9',
    webDist: path.join(env.dataDir, 'sem-front'),
  });
  return {
    env,
    core,
    app,
    cookie: `${SESSION_COOKIE}=${env.grant.token}`,
    weather,
    close() {
      handle.close();
      cleanupDomain();
    },
  };
}

afterEach(() => {
  harness?.close();
  harness = undefined;
  cleanup();
});

const WEEK = '2027-01-11';
const REVIEW_WEEK = '2027-01-04';
const DAY = '2027-01-15';

interface Synthetic {
  readonly userId: string;
  readonly cookie: string;
}

function syntheticUser(displayName: string): Synthetic {
  const userId = newId();
  const now = current().env.clock.now();
  current()
    .core.db.insert(users)
    .values({ id: userId, displayName, createdAt: now, updatedAt: now })
    .run();
  const token = `synthetic-${userId}`;
  current()
    .core.db.insert(sessions)
    .values({
      userId,
      tokenHash: createHash('sha256').update(token, 'utf8').digest('hex'),
      expiresAt: now + 86_400_000,
      lastSeenAt: now,
      lockedAt: null,
      userAgent: null,
      createdAt: now,
      updatedAt: now,
    })
    .run();
  return { userId, cookie: `${SESSION_COOKIE}=${token}` };
}

function addMember(userId: string, cupolaId: string, role: 'owner' | 'editor' | 'viewer'): void {
  const now = current().env.clock.now();
  current()
    .core.db.insert(cupolaMembers)
    .values({
      id: newId(),
      userId,
      cupolaId,
      role,
      createdAt: now,
      updatedAt: now,
      revision: 1,
    })
    .run();
}

async function createCupola(cookie: string, name = 'Casa'): Promise<string> {
  const response = await call(current().app, `${API}/cupolas`, { cookie, json: { name } });
  expect(response.status).toBe(201);
  return text((await readJson(response)).id);
}

interface SharedScene {
  readonly cupolaId: string;
  readonly editor: Synthetic;
  readonly viewer: Synthetic;
  readonly outsider: Synthetic;
  readonly journalPageId: string;
  readonly reviewPageId: string;
  readonly motherPageId: string;
}

async function sharedScene(): Promise<SharedScene> {
  const cupolaId = await createCupola(current().cookie);
  const editor = syntheticUser('Editora');
  const viewer = syntheticUser('Leitora');
  const outsider = syntheticUser('Fora');
  addMember(editor.userId, cupolaId, 'editor');
  addMember(viewer.userId, cupolaId, 'viewer');

  const opened = await readJson(
    await call(current().app, `${API}/journal/${DAY}/open`, {
      method: 'POST',
      cookie: current().cookie,
    }),
  );
  const review = await readJson(
    await call(current().app, `${API}/reviews/${REVIEW_WEEK}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: { highlight: 'Segredo do mar' }, keepFocus: [], newFocus: [] },
    }),
  );
  const journalPageId = text(opened.pageId);
  const journalPage = await readJson(
    await call(current().app, `${API}/pages/${journalPageId}`, { cookie: current().cookie }),
  );
  await call(current().app, `${API}/journal/${DAY}`, {
    method: 'PUT',
    cookie: current().cookie,
    json: { mood: 5, starred: true, highlight: 'Segredo do mar' },
  });
  return {
    cupolaId,
    editor,
    viewer,
    outsider,
    journalPageId,
    reviewPageId: text(review.pageId),
    motherPageId: text(journalPage.parentId),
  };
}

const MISSING_ID = '01234567-89ab-7def-8123-456789abcdef';

describe('6.7-1: membro de cúpula não lê diário nem revisão', () => {
  it('não abre a nota do diário nem a da revisão por /pages/:id', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      for (const pageId of [scene.journalPageId, scene.reviewPageId, scene.motherPageId]) {
        const response = await call(current().app, `${API}/pages/${pageId}`, {
          cookie: member.cookie,
        });
        expect(response.status).toBe(404);
        expect(await response.text()).not.toContain('Segredo do mar');
      }
    }
  });

  it('não encontra a nota do diário nem a da revisão pela busca', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      expect(
        await readItems(
          await call(current().app, `${API}/search?q=Diário`, {
            cookie: member.cookie,
          }),
        ),
      ).toEqual([]);
      expect(
        await readItems(
          await call(current().app, `${API}/search?q=Revisão`, {
            cookie: member.cookie,
          }),
        ),
      ).toEqual([]);
    }
  });

  it('não lê a nota por backlinks nem por attached', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      for (const suffix of ['backlinks', 'attached']) {
        const response = await call(
          current().app,
          `${API}/pages/${scene.journalPageId}/${suffix}`,
          { cookie: member.cookie },
        );
        expect(response.status).toBe(404);
        expect(await response.text()).not.toContain('Segredo do mar');
      }
    }
  });

  it('o "Meu ano" do membro não traz o destaque nem conta o diário do dono', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      const response = await call(current().app, `${API}/year/2027`, { cookie: member.cookie });
      expect(response.status).toBe(200);
      const body = await response.text();
      expect(body).not.toContain('Segredo do mar');
      const summary = JSON.parse(body) as Record<string, unknown>;
      expect(summary.notes).toEqual({ written: 0, journalDays: 0, reviews: 0 });
      expect(summary.highlights).toEqual([]);
    }
  });

  it('o painel por área não mostra a nota pessoal de outro usuário', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    const areas = await readItems(
      await call(current().app, `${API}/life-areas`, { cookie: current().cookie }),
    );
    const areaId = text(areas[0]?.id);
    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      const response = await call(current().app, `${API}/life-areas/${areaId}/panel`, {
        cookie: member.cookie,
      });
      expect(response.status).toBe(404);
      expect(await response.text()).not.toContain('Segredo do mar');
    }
  });
});

describe('6.7-2: nota de diário, de revisão e página-mãe não vão para cúpula pelo vínculo de projeto', () => {
  it('POST e PATCH /projects com pageId respondem 400 special_page_personal e a nota continua pessoal', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    const targets = [scene.journalPageId, scene.reviewPageId, scene.motherPageId];
    for (const pageId of targets) {
      const response = await call(current().app, `${API}/projects`, {
        method: 'POST',
        cookie: current().cookie,
        json: { cupolaId: scene.cupolaId, name: 'Reforma', pageId },
      });
      expect(response.status).toBe(400);
      expect((await readError(response)).code).toBe('special_page_personal');
      const page = await readJson(
        await call(current().app, `${API}/pages/${pageId}`, { cookie: current().cookie }),
      );
      expect(page.cupolaId).toBeNull();
    }

    const project = await readJson(
      await call(current().app, `${API}/projects`, {
        method: 'POST',
        cookie: current().cookie,
        json: { cupolaId: scene.cupolaId, name: 'Pintura' },
      }),
    );
    const patched = await call(current().app, `${API}/projects/${text(project.id)}`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: { baseRevision: project.revision, pageId: scene.journalPageId },
    });
    expect(patched.status).toBe(400);
    expect((await readError(patched)).code).toBe('special_page_personal');
    const journal = await readJson(
      await call(current().app, `${API}/pages/${scene.journalPageId}`, {
        cookie: current().cookie,
      }),
    );
    expect(journal.cupolaId).toBeNull();
  });
});

describe('A1: o vínculo de projeto não leva diário nem revisão para a cúpula', () => {
  it('a nota especial recusada continua legível só pelo dono, nunca pelos membros da cúpula', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    for (const pageId of [scene.journalPageId, scene.reviewPageId]) {
      const refused = await call(current().app, `${API}/projects`, {
        method: 'POST',
        cookie: current().cookie,
        json: { cupolaId: scene.cupolaId, name: 'Reforma', pageId },
      });
      expect(refused.status).toBe(400);
      expect((await readError(refused)).code).toBe('special_page_personal');
    }

    const journal = await call(current().app, `${API}/pages/${scene.journalPageId}`, {
      cookie: current().cookie,
    });
    expect(journal.status).toBe(200);
    expect(await journal.text()).toContain('Diário: 15 de janeiro de 2027');

    for (const member of [scene.editor, scene.viewer, scene.outsider]) {
      for (const pageId of [scene.journalPageId, scene.reviewPageId]) {
        const response = await call(current().app, `${API}/pages/${pageId}`, {
          cookie: member.cookie,
        });
        expect(response.status).toBe(404);
        expect(await response.text()).not.toContain('Segredo do mar');
      }
    }
  });
});

describe('6.7-3: exportação e importação mantêm o diário pessoal', () => {
  it('a nota viaja sem cúpula e volta pessoal na importação', async () => {
    harness = await openHarness();
    const scene = await sharedScene();
    const exported = await readJson(
      await call(current().app, `${API}/export`, {
        cookie: current().cookie,
        json: { password: PASSWORD },
      }),
    );
    const data = JSON.parse(readFileSync(path.join(text(exported.path), 'data.json'), 'utf8')) as {
      tables: Record<string, Record<string, unknown>[]>;
    };
    const page = data.tables.pages?.find((row) => row.id === scene.journalPageId);
    expect(page).toMatchObject({ cupola_id: null });

    const imported = createCupula({
      dataDir: tempDir(),
      now: createClock().now,
      testKdf: TEST_KDF,
      logger: silentLogger,
    });
    try {
      await imported.setupFromExport(PASSWORD, text(exported.path));
      const ctx = imported.ctx({ userId: current().env.grant.userId }, 'importado');
      const day = imported.services.journal.get(ctx, DAY);
      expect(day.pageId).toBe(scene.journalPageId);
      expect(imported.services.pages.get(ctx, scene.journalPageId).cupolaId).toBeNull();
      expect(imported.services.journal.update(ctx, DAY, { mood: 5 }).mood).toBe(5);
    } finally {
      imported.close();
    }
  });
});

describe('6.7-4: dados pessoais de outro usuário não vazam', () => {
  it('o diário de outro dia é vazio, não o do dono', async () => {
    harness = await openHarness();
    await sharedScene();
    const other = syntheticUser('Outra');
    const response = await call(current().app, `${API}/journal/${DAY}`, { cookie: other.cookie });
    expect(response.status).toBe(200);
    expect(await readJson(response)).toEqual({
      day: DAY,
      pageId: null,
      mood: null,
      starred: false,
      highlight: null,
    });
  });

  it('a revisão de outro usuário responde 404', async () => {
    harness = await openHarness();
    await sharedScene();
    const other = syntheticUser('Outra');
    const response = await call(current().app, `${API}/reviews/${REVIEW_WEEK}`, {
      cookie: other.cookie,
    });
    expect(response.status).toBe(404);
    expect((await readError(response)).message).toBe('Revisão não encontrada.');
    expect(
      (await call(current().app, `${API}/reviews/pending`, { cookie: other.cookie })).status,
    ).toBe(200);
  });

  it('a busca recente de outro usuário responde 404', async () => {
    harness = await openHarness();
    const recent = await readJson(
      await call(current().app, `${API}/search/recents`, {
        cookie: current().cookie,
        json: { query: 'viagem secreta' },
      }),
    );
    const other = syntheticUser('Outra');
    const response = await call(current().app, `${API}/search/recents/${text(recent.id)}`, {
      method: 'DELETE',
      cookie: other.cookie,
    });
    expect(response.status).toBe(404);
    expect(
      await readItems(
        await call(current().app, `${API}/search/recents`, { cookie: current().cookie }),
      ),
    ).toHaveLength(1);
  });

  it('a frase de outro usuário responde 404 e não aparece na lista', async () => {
    harness = await openHarness();
    const quote = await readJson(
      await call(current().app, `${API}/quotes`, {
        cookie: current().cookie,
        json: { text: 'Frase particular' },
      }),
    );
    const other = syntheticUser('Outra');
    const patched = await call(current().app, `${API}/quotes/${text(quote.id)}`, {
      method: 'PATCH',
      cookie: other.cookie,
      json: { text: 'Invadida' },
    });
    expect(patched.status).toBe(404);
    const removed = await call(current().app, `${API}/quotes/${text(quote.id)}`, {
      method: 'DELETE',
      cookie: other.cookie,
    });
    expect(removed.status).toBe(404);
    expect(
      await readItems(await call(current().app, `${API}/quotes`, { cookie: other.cookie })),
    ).toEqual([]);
  });

  it('o foco em tarefa pessoal de outro usuário responde 404', async () => {
    harness = await openHarness();
    const task = await readJson(
      await call(current().app, `${API}/tasks`, {
        cookie: current().cookie,
        json: { title: 'Tarefa do dono' },
      }),
    );
    const other = syntheticUser('Outra');
    const response = await call(current().app, `${API}/tasks/${text(task.id)}/focus`, {
      method: 'PUT',
      cookie: other.cookie,
      json: { weekStart: WEEK },
    });
    expect(response.status).toBe(404);
  });
});

describe('6.7-5 e 6.7-6: repasse do clima', () => {
  it('desligado não faz requisição (o cliente falso conta zero)', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/settings`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: {
        online: { enabled: false },
        weather: {
          city: {
            name: 'São Paulo',
            admin: 'São Paulo',
            country: 'Brasil',
            latitude: -23.5505,
            longitude: -46.6333,
            timeZone: 'America/Sao_Paulo',
          },
        },
      },
    });
    const response = await call(current().app, `${API}/weather`, { cookie: current().cookie });
    expect(response.status).toBe(204);
    expect(current().weather.callCount()).toBe(0);
  });

  it('o cliente usa o host fixo, não segue redirect e recusa resposta inválida', async () => {
    const calls: { url: URL; init: RequestInit | undefined }[] = [];
    const client = createOpenMeteoWeatherClient({
      fetch: (input: Parameters<typeof fetch>[0], init?: RequestInit) => {
        const href =
          typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
        calls.push({ url: new URL(href), init });
        return Promise.resolve(
          Response.json({
            current: { temperature_2m: 23.4, weather_code: 61 },
            daily: {
              time: ['2027-01-15'],
              weather_code: [3],
              temperature_2m_max: [27.1],
              temperature_2m_min: [18.3],
            },
          }),
        );
      },
    });
    await client.forecast(-23.5505, -46.6333, 'America/Sao_Paulo');
    const call0 = calls[0];
    expect(call0?.url.origin).toBe('https://api.open-meteo.com');
    expect(call0?.url.pathname).toBe('/v1/forecast');
    expect(call0?.url.searchParams.get('latitude')).toBe('-23.55');
    expect(call0?.url.searchParams.get('longitude')).toBe('-46.63');
    expect(call0?.url.searchParams.get('forecast_days')).toBe('4');
    expect(call0?.url.searchParams.get('timezone')).toBe('America/Sao_Paulo');
    expect(call0?.init).toMatchObject({ redirect: 'error', credentials: 'omit' });

    const invalid = createOpenMeteoWeatherClient({
      fetch: () => Promise.resolve(Response.json({ nada: true })),
    });
    await expect(invalid.forecast(-23.55, -46.63, 'America/Sao_Paulo')).rejects.toBeInstanceOf(
      ExternalError,
    );
  });
});

describe('6.7-7: limpar as buscas recentes apaga de fato', () => {
  it('depois de limpar, a lista fica vazia e só a próxima busca aparece', async () => {
    harness = await openHarness();
    for (const query of ['viagem', 'casa']) {
      current().env.clock.advance(1_000);
      await call(current().app, `${API}/search/recents`, {
        cookie: current().cookie,
        json: { query },
      });
    }
    expect(
      await readItems(
        await call(current().app, `${API}/search/recents`, { cookie: current().cookie }),
      ),
    ).toHaveLength(2);
    await call(current().app, `${API}/search/recents`, {
      method: 'DELETE',
      cookie: current().cookie,
    });
    expect(
      await readItems(
        await call(current().app, `${API}/search/recents`, { cookie: current().cookie }),
      ),
    ).toEqual([]);
    current().env.clock.advance(1_000);
    await call(current().app, `${API}/search/recents`, {
      cookie: current().cookie,
      json: { query: 'nova' },
    });
    const items = await readItems(
      await call(current().app, `${API}/search/recents`, { cookie: current().cookie }),
    );
    expect(items.map((item) => item.query)).toEqual(['nova']);
  });
});

describe('6.7-8: foco em tarefa de cúpula é do membro', () => {
  it('o foco do dono não aparece para o editor da mesma cúpula', async () => {
    harness = await openHarness();
    const cupolaId = await createCupola(current().cookie);
    const editor = syntheticUser('Editora');
    addMember(editor.userId, cupolaId, 'editor');
    const project = await readJson(
      await call(current().app, `${API}/projects`, {
        cookie: current().cookie,
        json: { name: 'Reforma da cúpula', cupolaId },
      }),
    );
    const task = await readJson(
      await call(current().app, `${API}/tasks`, {
        cookie: current().cookie,
        json: { title: 'Comprar tinta', projectId: project.id },
      }),
    );
    const marked = await call(current().app, `${API}/tasks/${text(task.id)}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect(marked.status).toBe(200);

    const mine = await readJson(
      await call(current().app, `${API}/tasks/focus?weekStart=${WEEK}`, {
        cookie: current().cookie,
      }),
    );
    expect(mine.count).toBe(1);
    const theirs = await readJson(
      await call(current().app, `${API}/tasks/focus?weekStart=${WEEK}`, {
        cookie: editor.cookie,
      }),
    );
    expect(theirs).toEqual({ items: [], count: 0 });
  });
});

describe('6.7-9: tetos', () => {
  it('a 51ª tarefa em foco responde focus_limit', async () => {
    harness = await openHarness();
    const ctx = current().env.vault.ctx(current().env.grant, 'semente');
    for (let index = 1; index <= 50; index += 1) {
      const task = current().env.vault.services.tasks.create(ctx, {
        title: `Foco ${String(index)}`,
      });
      current().env.vault.services.taskFocus.mark(ctx, task.id, WEEK);
    }
    const extra = current().env.vault.services.tasks.create(ctx, { title: 'A 51ª' });
    const response = await call(current().app, `${API}/tasks/${extra.id}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect(response.status).toBe(400);
    expect((await readError(response)).code).toBe('focus_limit');
  });

  it('a 501ª frase própria é recusada', async () => {
    harness = await openHarness();
    const ctx = current().env.vault.ctx(current().env.grant, 'semente');
    for (let index = 1; index <= 500; index += 1) {
      current().env.vault.services.quotes.create(ctx, { text: `Frase ${String(index)}` });
    }
    const response = await call(current().app, `${API}/quotes`, {
      cookie: current().cookie,
      json: { text: 'A 501ª' },
    });
    expect(response.status).toBe(409);
    expect((await readError(response)).message).toBe('Você já tem 500 frases.');
  });

  it('aceita oito perguntas de revisão e recusa a nona', async () => {
    harness = await openHarness();
    const eight = Array.from({ length: 7 }, (_, index) => ({
      id: `q${String(index + 1)}`,
      text: `Pergunta ${String(index + 1)}`,
    }));
    eight.push({ id: 'highlight', text: 'Destaque da semana' });
    const ok = await call(current().app, `${API}/settings`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: { review: { questions: eight } },
    });
    expect(ok.status).toBe(200);
    const nine = [...eight, { id: 'q9', text: 'Pergunta 9' }];
    const tooMany = await call(current().app, `${API}/settings`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: { review: { questions: nine } },
    });
    expect(tooMany.status).toBe(400);
  });

  it('aceita resposta de 10 000 caracteres e recusa 10 001', async () => {
    harness = await openHarness();
    const tooLong = await call(current().app, `${API}/reviews/${REVIEW_WEEK}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: { good: 'x'.repeat(10_001) }, keepFocus: [], newFocus: [] },
    });
    expect(tooLong.status).toBe(400);
    const atLimit = await call(current().app, `${API}/reviews/${REVIEW_WEEK}/complete`, {
      method: 'POST',
      cookie: current().cookie,
      json: { answers: { good: 'x'.repeat(10_000) }, keepFocus: [], newFocus: [] },
    });
    expect(atLimit.status).toBe(200);
    const review = await readJson(atLimit);
    expect(String(review.answers && (review.answers as Record<string, unknown>).good)).toHaveLength(
      10_000,
    );
  });
});

describe('6.7-10: exportação inclui as tabelas pessoais e exclui o cache do clima', () => {
  it('o arquivo exportado tem as tabelas pessoais e não tem weather_cache', async () => {
    harness = await openHarness();
    await call(current().app, `${API}/settings`, {
      method: 'PATCH',
      cookie: current().cookie,
      json: {
        weather: {
          city: {
            name: 'São Paulo',
            admin: 'São Paulo',
            country: 'Brasil',
            latitude: -23.5505,
            longitude: -46.6333,
            timeZone: 'America/Sao_Paulo',
          },
        },
      },
    });
    await call(current().app, `${API}/journal/${DAY}/open`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/reviews/${REVIEW_WEEK}/skip`, {
      method: 'POST',
      cookie: current().cookie,
    });
    await call(current().app, `${API}/search/recents`, {
      cookie: current().cookie,
      json: { query: 'viagem' },
    });
    await call(current().app, `${API}/quotes`, {
      cookie: current().cookie,
      json: { text: 'Frase' },
    });
    const task = await readJson(
      await call(current().app, `${API}/tasks`, {
        cookie: current().cookie,
        json: { title: 'Em foco' },
      }),
    );
    await call(current().app, `${API}/tasks/${text(task.id)}/focus`, {
      method: 'PUT',
      cookie: current().cookie,
      json: { weekStart: WEEK },
    });
    expect((await call(current().app, `${API}/weather`, { cookie: current().cookie })).status).toBe(
      200,
    );

    const exported = await readJson(
      await call(current().app, `${API}/export`, {
        cookie: current().cookie,
        json: { password: PASSWORD },
      }),
    );
    const data = JSON.parse(readFileSync(path.join(text(exported.path), 'data.json'), 'utf8')) as {
      tables: Record<string, unknown[]>;
    };
    const tables = Object.keys(data.tables);
    for (const table of [
      'special_pages',
      'journal_days',
      'weekly_reviews',
      'task_focus',
      'search_recents',
      'quotes',
    ]) {
      expect(tables).toContain(table);
    }
    expect(tables).not.toContain('weather_cache');
    expect(data.tables.journal_days).toHaveLength(1);
    expect(data.tables.weekly_reviews).toHaveLength(1);
    expect(data.tables.task_focus).toHaveLength(1);
    expect(data.tables.search_recents).toHaveLength(1);
    expect(data.tables.quotes).toHaveLength(1);
  });

  it('o backup manual é criado e verificado', async () => {
    harness = await openHarness();
    const created = await call(current().app, `${API}/backups`, {
      method: 'POST',
      cookie: current().cookie,
    });
    expect(created.status).toBe(201);
    const backup = await readJson(created);
    const verified = await call(current().app, `${API}/backups/${text(backup.id)}/verify`, {
      method: 'POST',
      cookie: current().cookie,
      json: {},
    });
    expect(verified.status).toBe(200);
    const verification = await readJson(verified);
    expect(verification, JSON.stringify(verification)).toMatchObject({ ok: true });
    expect(MISSING_ID).not.toBe(backup.id);
  });
});
