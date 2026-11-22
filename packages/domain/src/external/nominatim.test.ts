import { describe, expect, it } from 'vitest';
import { ValidationError } from '../errors.ts';
import { ExternalError } from './http.ts';
import { createNominatimPlaceSearchClient } from './nominatim.ts';

function fakeFetch(payload: unknown): { fetcher: typeof fetch; calls: string[] } {
  const calls: string[] = [];
  const fetcher = (input: string | URL | Request): Promise<Response> => {
    const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
    calls.push(url);
    return Promise.resolve(Response.json(payload));
  };
  return { fetcher: fetcher, calls };
}

const SINTRA = {
  display_name: 'Sintra, Lisboa, Portugal',
  name: 'Sintra',
  address: { city: 'Sintra', country: 'Portugal', country_code: 'pt' },
  lat: '38.8029',
  lon: '-9.3817',
};

describe('Nominatim: busca de lugar (6.2)', () => {
  it('consulta o caminho fixo com o texto, 5 resultados e endereço, sem dado do usuário', async () => {
    const { fetcher, calls } = fakeFetch([SINTRA]);
    const client = createNominatimPlaceSearchClient({ fetch: fetcher });
    const items = await client.search('  Sintra  ');
    expect(calls[0]).toBe(
      'https://nominatim.openstreetmap.org/search?q=Sintra&format=jsonv2&addressdetails=1&limit=5',
    );
    expect(items).toEqual([
      {
        displayName: 'Sintra, Lisboa, Portugal',
        name: 'Sintra',
        city: 'Sintra',
        country: 'Portugal',
        countryCode: 'PT',
        lat: 38.8029,
        lon: -9.3817,
      },
    ]);
  });

  it('recusa termo vazio, longo ou com controle e HTML antes de qualquer fetch', async () => {
    const { fetcher, calls } = fakeFetch([]);
    const client = createNominatimPlaceSearchClient({ fetch: fetcher });
    for (const term of ['', '   ', 'a'.repeat(121), 'Sintra\nPorto', 'Sintra <b>', 'Sintra >']) {
      await expect(client.search(term)).rejects.toBeInstanceOf(ValidationError);
    }
    expect(calls).toHaveLength(0);
  });

  it('descarta item sem país da lista, coordenada fora ou nome, e corta no teto de campo', async () => {
    const { fetcher } = fakeFetch([
      { ...SINTRA, address: { ...SINTRA.address, country_code: 'xx' } },
      { ...SINTRA, lat: '91' },
      { display_name: '', name: '', address: { city: 'X', country: 'Y', country_code: 'PT' } },
      {
        display_name: `Sintra ${'a'.repeat(400)}`,
        name: `Sintra ${'b'.repeat(200)}`,
        address: {
          city: `Sintra ${'c'.repeat(200)}`,
          country: `Portugal ${'d'.repeat(100)}`,
          country_code: 'PT',
        },
        lat: '38.8',
        lon: '-9.4',
      },
      SINTRA,
      SINTRA,
      SINTRA,
      SINTRA,
    ]);
    const client = createNominatimPlaceSearchClient({ fetch: fetcher });
    const items = await client.search('Sintra');
    expect(items).toHaveLength(5);
    const [first] = items;
    expect(first?.displayName).toHaveLength(300);
    expect(first?.name).toHaveLength(120);
    expect(first?.city).toHaveLength(120);
    expect(first?.country).toHaveLength(80);
  });

  it('fecha em network quando a resposta não é uma lista', async () => {
    const client = createNominatimPlaceSearchClient({ fetch: fakeFetch({ error: 'x' }).fetcher });
    await expect(client.search('Sintra')).rejects.toBeInstanceOf(ExternalError);
  });

  it('devolve lista vazia quando o Nominatim não acha nada', async () => {
    const client = createNominatimPlaceSearchClient({ fetch: fakeFetch([]).fetcher });
    await expect(client.search('Lugar inexistente')).resolves.toEqual([]);
  });
});
