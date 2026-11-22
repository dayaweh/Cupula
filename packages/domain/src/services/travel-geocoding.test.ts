import { describe, expect, it } from 'vitest';
import type { Ctx } from '../ctx.ts';
import { InvalidStateError, ValidationError } from '../errors.ts';
import { ExternalError } from '../external/http.ts';
import { createFakePlaceSearchClient } from '../test-support/travel-fake-places.ts';
import { createTravelGeocodingService } from './travel-geocoding.ts';

const DAY = 24 * 60 * 60 * 1_000;

function ctx(): Ctx {
  return { userId: 'u1', actor: { type: 'user', id: 'u1' }, requestId: 'req-1', now: () => 0 };
}

interface Harness {
  readonly service: ReturnType<typeof createTravelGeocodingService>;
  readonly fake: ReturnType<typeof createFakePlaceSearchClient>;
  readonly waits: number[];
  readonly clock: () => number;
  readonly advance: (ms: number) => void;
}

function harness(options: { online?: boolean; fail?: 'network' | 'timeout' } = {}): Harness {
  const fake = createFakePlaceSearchClient(
    options.fail === undefined ? {} : { fail: options.fail },
  );
  let now = 1_800_000_000_000;
  const waits: number[] = [];
  const service = createTravelGeocodingService({
    client: fake.client,
    online: () => options.online ?? true,
    now: () => now,
    wait: (ms) => {
      waits.push(ms);
      now += ms;
      return Promise.resolve();
    },
  });
  return {
    service,
    fake,
    waits,
    clock: () => now,
    advance: (ms) => {
      now += ms;
    },
  };
}

describe('busca de lugar: fila de 1 pedido por segundo (6.8)', () => {
  it('faz o segundo pedido esperar o resto do segundo, com o relógio injetado', async () => {
    const { service, fake, waits } = harness();
    await service.search(ctx(), 'Sintra');
    await service.search(ctx(), 'Lisboa');
    expect(fake.terms).toEqual(['Sintra', 'Lisboa']);
    expect(waits).toEqual([1_000]);
  });

  it('não espera quando o pedido anterior já passou de um segundo', async () => {
    const { service, fake, waits, advance } = harness();
    await service.search(ctx(), 'Sintra');
    advance(1_000);
    await service.search(ctx(), 'Lisboa');
    expect(fake.callCount()).toBe(2);
    expect(waits).toEqual([]);
  });

  it('pedidos simultâneos saem em série, um por segundo', async () => {
    const { service, fake, waits } = harness();
    await Promise.all([
      service.search(ctx(), 'Sintra'),
      service.search(ctx(), 'Lisboa'),
      service.search(ctx(), 'Porto'),
    ]);
    expect(fake.terms).toEqual(['Sintra', 'Lisboa', 'Porto']);
    expect(waits).toEqual([1_000, 1_000]);
  });
});

describe('busca de lugar: cache de 30 dias (4.9)', () => {
  it('guarda por consulta normalizada e não repete a chamada', async () => {
    const { service, fake } = harness();
    const first = await service.search(ctx(), 'Sintra');
    const second = await service.search(ctx(), '  sintra  ');
    const third = await service.search(ctx(), 'SINTRA');
    expect(first.items).toHaveLength(2);
    expect(second.items).toEqual(first.items);
    expect(third.items).toEqual(first.items);
    expect(fake.callCount()).toBe(1);
  });

  it('expira em 30 dias e volta a consultar', async () => {
    const { service, fake, advance } = harness();
    await service.search(ctx(), 'Sintra');
    advance(29 * DAY);
    await service.search(ctx(), 'Sintra');
    expect(fake.callCount()).toBe(1);
    advance(2 * DAY);
    await service.search(ctx(), 'Sintra');
    expect(fake.callCount()).toBe(2);
  });

  it('não guarda resultado de falha', async () => {
    const { service, fake } = harness({ fail: 'network' });
    await expect(service.search(ctx(), 'Sintra')).rejects.toBeInstanceOf(ExternalError);
    await expect(service.search(ctx(), 'Sintra')).rejects.toBeInstanceOf(ExternalError);
    expect(fake.callCount()).toBe(2);
  });

  it('guarda no máximo 500 consultas e despeja a mais antiga', async () => {
    const { service, fake } = harness();
    for (let index = 0; index < 501; index += 1) {
      await service.search(ctx(), `lugar ${index}`);
    }
    await service.search(ctx(), 'lugar 500');
    expect(fake.callCount()).toBe(501);
    await service.search(ctx(), 'lugar 0');
    expect(fake.callCount()).toBe(502);
  });
});

describe('busca de lugar: entrada e interruptor (2.13)', () => {
  it('recusa termo vazio, longo ou com controle e HTML antes do cliente', async () => {
    const { service, fake } = harness();
    for (const term of ['', '   ', 'a'.repeat(121), 'Sintra\nPorto', 'Sintra <b>']) {
      await expect(service.search(ctx(), term)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(fake.callCount()).toBe(0);
  });

  it('com recursos online desligados responde 409 e não chama o cliente', async () => {
    const { service, fake } = harness({ online: false });
    await expect(service.search(ctx(), 'Sintra')).rejects.toBeInstanceOf(InvalidStateError);
    await expect(service.search(ctx(), 'Sintra')).rejects.toThrow(
      'Recursos online desligados nos Ajustes.',
    );
    expect(fake.callCount()).toBe(0);
  });

  it('o interruptor é de quem pede, não do dono do cofre', async () => {
    const fake = createFakePlaceSearchClient();
    const service = createTravelGeocodingService({
      client: fake.client,
      online: (request) => request.userId === 'u1',
    });
    await expect(service.search(ctx(), 'Sintra')).resolves.toBeDefined();
    await expect(service.search({ ...ctx(), userId: 'u2' }, 'Porto')).rejects.toBeInstanceOf(
      InvalidStateError,
    );
    await expect(service.search(ctx(), 'Sintra')).resolves.toBeDefined();
    expect(fake.callCount()).toBe(1);
  });
});
