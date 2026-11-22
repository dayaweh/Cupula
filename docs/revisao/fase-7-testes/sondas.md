# Sondas da revisão da fase 7

Trechos dos testes que confirmam cada achado alto ou médio de `docs/revisao/fase-7.md`. Nenhum arquivo de teste foi deixado no projeto; estes trechos rodaram em arquivos temporários (descritos em cada seção) e foram apagados ao fim.

## A — desfazer a edição da pessoa (REV-7-01)

Arquivo temporário: `packages/domain/src/services/_r7-probe-undo.test.ts`. Resultado: vermelho (`expected [ 'helena@trabalho.com' ] to deeply equal [ 'helena@exemplo.com' ]`).

```ts
import path from 'node:path';
import { expect, it } from 'vitest';
import { DiskFileStore } from '@cupula/storage';
import { Core } from '../core.ts';
import { silentLogger } from '../ctx.ts';
import { createRegistry } from '../entities.ts';
import { cleanup, openVault, rawHandle } from '../test-helpers.ts';
import { createActivityService } from './activity.ts';
import { createPeopleService } from './people.ts';

it('desfazer a edição da pessoa devolve e-mails, telefones e círculos', async () => {
  const env = await openVault();
  const handle = await rawHandle(env.dataDir);
  const core = new Core({
    handle,
    registry: createRegistry(),
    dataDir: env.dataDir,
    fileStore: new DiskFileStore(path.join(env.dataDir, 'files-probe')),
    filesKey: Buffer.alloc(32, 81),
    dbKey: Buffer.alloc(32, 82),
    logger: silentLogger,
    now: env.clock.now,
  });
  try {
    const people = createPeopleService(core);
    const activity = createActivityService(core);
    const created = people.create(env.ctx, {
      name: 'Helena Prado',
      emails: [{ label: 'Pessoal', address: 'helena@exemplo.com' }],
      phones: [{ label: 'Celular', number: '11987654321' }],
    });
    people.update(env.ctx, created.id, 1, {
      emails: [{ label: 'Trabalho', address: 'helena@trabalho.com' }],
      phones: [],
    });
    const entry = activity
      .list(env.ctx, { limit: 20, entityType: 'person' })
      .items.find((item) => item.action === 'update' && item.entityId === created.id);
    expect(entry?.id).toBeDefined();
    activity.undo(env.ctx, entry?.id ?? '');
    const after = people.get(env.ctx, created.id);
    expect(after.emails.map((email) => email.address)).toEqual(['helena@exemplo.com']);
    expect(after.phones.map((phone) => phone.number)).toEqual(['11987654321']);
  } finally {
    handle.close();
    cleanup();
  }
});
```

## B — interação no dia local com fuso a leste de UTC (REV-7-03)

Arquivo temporário: `apps/server/src/routes/_r7-probe-tz.test.ts`. Resultado: vermelho (`expected 400 to be 201`).

```ts
import path from 'node:path';
import { expect, it, vi } from 'vitest';
import { createCupula } from '@cupula/domain';
import { createApp } from '../app.ts';
import {
  API,
  PASSWORD,
  PORT,
  call,
  cleanup,
  readJson,
  sessionCookie,
  tempDir,
} from '../test-helpers.ts';

const FIXED_NOW = Date.UTC(2026, 10, 21, 10, 30);

it('aceita interação no dia local do usuário mesmo quando o UTC já virou o dia anterior', async () => {
  vi.useFakeTimers({ now: FIXED_NOW, shouldAdvanceTime: false });
  const dataDir = tempDir();
  const vault = createCupula({
    dataDir,
    testKdf: { memoryKiB: 8, iterations: 1, parallelism: 1 },
    now: () => FIXED_NOW,
  });
  const logger = { info: () => undefined, warn: () => undefined, error: () => undefined };
  const app = createApp({
    vault,
    port: PORT,
    version: '9.9.9',
    logger,
    webDist: path.join(dataDir, 'sem-front'),
  });
  try {
    const setup = await call(app, `${API}/auth/setup`, { json: { password: PASSWORD } });
    const cookie = sessionCookie(setup);
    const patched = await call(app, `${API}/settings`, {
      method: 'PATCH',
      json: { calendar: { timeZone: 'Pacific/Kiritimati' } },
      cookie,
    });
    expect(patched.status).toBe(200);
    const created = await call(app, `${API}/people`, { json: { name: 'Helena Prado' }, cookie });
    expect(created.status).toBe(201);
    const person = await readJson(created);
    const interaction = await call(app, `${API}/people/${String(person.id)}/interactions`, {
      json: { kind: 'call', occurredOn: '2026-11-22', summary: 'Ligação de hoje' },
      cookie,
    });
    expect(interaction.status).toBe(201);
    expect(await interaction.text()).toContain('2026-11-22');
  } finally {
    vault.close();
    cleanup();
    vi.useRealTimers();
  }
});
```

Obs.: o esquema do contrato usa o relógio real do processo (`new Date()`), não o `now` injetado no cofre; por isso a sonda congela também o `Date` global com `vi.useFakeTimers`.

## C — "esta e as seguintes" com pessoas (REV-7-04)

Arquivo temporário: `apps/server/src/routes/_r7-probe-event.test.ts`. Resultado: vermelho (`people: []` na série nova).

```ts
import { expect, it } from 'vitest';
import { API, call, cleanup, readItems, readJson, signedIn, text } from '../test-helpers.ts';

const TIME_ZONE = 'America/Sao_Paulo';

it('editar "esta e as seguintes" aplica as pessoas na série nova', async () => {
  const signed = await signedIn();
  try {
    const [calendar] = await readItems(
      await call(signed.app, `${API}/calendars`, { cookie: signed.cookie }),
    );
    const calendarId = text(calendar?.id);
    const ana = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Ana' } }),
    );
    const bia = await readJson(
      await call(signed.app, `${API}/people`, { cookie: signed.cookie, json: { name: 'Bia' } }),
    );
    const startAt = Math.floor((Date.now() + 3 * 86_400_000) / 60_000) * 60_000;
    const created = await call(signed.app, `${API}/events`, {
      cookie: signed.cookie,
      json: {
        calendarId,
        title: 'Série',
        allDay: false,
        startAt,
        endAt: startAt + 3_600_000,
        timeZone: TIME_ZONE,
        rrule: 'FREQ=DAILY;COUNT=5',
        personIds: [String(ana.id)],
      },
    });
    expect(created.status).toBe(201);
    const eventId = text((await readJson(created)).id);

    const patched = await call(signed.app, `${API}/events/${eventId}`, {
      method: 'PATCH',
      cookie: signed.cookie,
      json: {
        baseRevision: 1,
        scope: 'following',
        occurrence: startAt + 86_400_000,
        title: 'Série nova',
        personIds: [String(bia.id)],
      },
    });
    expect(patched.status).toBe(200);
    const write = await readJson(patched);
    const newEventId = text(write.eventId);
    expect(newEventId).not.toBe(eventId);

    const detail = await readJson(
      await call(signed.app, `${API}/events/${newEventId}`, { cookie: signed.cookie }),
    );
    expect(detail.people).toMatchObject([{ id: bia.id }]);
  } finally {
    cleanup();
  }
});
```

## D — teto de 5 000 pessoas no `create` (REV-7-02)

Trecho para `packages/domain/src/services/people.test.ts`; é preciso acrescentar `LIMITS` (já importado no arquivo) e `newId`, `people` e `ConflictError` (também já importados). Falha no HEAD (a pessoa 5 001 é criada); passa com a correção da M no disco, que põe `assertBelowLimit` dentro do `mutate` de `create`.

```ts
it('recusa a pessoa 5 001 com 409', () => {
  const base = {
    userId: fixture.ctx.userId,
    createdAt: fixture.ctx.now(),
    updatedAt: fixture.ctx.now(),
    remindDaysBefore: 3,
    revision: 1,
  };
  const rows = Array.from({ length: LIMITS.people }, (_, index) => ({
    ...base,
    id: newId(),
    name: `Pessoa ${String(index)}`,
    nameKey: `pessoa ${String(index)}`,
  }));
  for (let offset = 0; offset < rows.length; offset += 500) {
    fixture.handle.db
      .insert(people)
      .values(rows.slice(offset, offset + 500))
      .run();
  }
  expect(() => fixture.people.create(fixture.ctx, { name: 'A pessoa 5 001' })).toThrow(
    ConflictError,
  );
});
```
