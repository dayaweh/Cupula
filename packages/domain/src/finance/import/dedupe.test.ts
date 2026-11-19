import { describe, expect, it } from 'vitest';
import type { DedupeCandidate } from './dedupe.ts';
import { duplicateKind, markDuplicates, normalizeDescription, probableKey } from './dedupe.ts';

/**
 * Tabela de casos de duplicados (contrato da fase 5, 2.9): normalização da descrição,
 * duplicado certo pelo `FITID`, provável por dia + valor + descrição e repetição dentro do
 * próprio arquivo.
 */

const MERCADO: DedupeCandidate = {
  day: '2026-01-15',
  description: 'Mercado São José',
  amountCents: -4_590,
  externalId: 'X1',
};

function candidate(patch: Partial<DedupeCandidate>): DedupeCandidate {
  return { ...MERCADO, ...patch };
}

describe('importação: normalizeDescription', () => {
  const cases: readonly {
    readonly name: string;
    readonly text: string;
    readonly expected: string;
  }[] = [
    { name: 'minúsculas', text: 'MERCADO', expected: 'mercado' },
    { name: 'sem acento', text: 'Padaria São João', expected: 'padaria sao joao' },
    { name: 'espaços colapsados', text: '  Mercado    Central  ', expected: 'mercado central' },
    { name: 'espaço não separável', text: 'Compra\u00a0cartão', expected: 'compra cartao' },
    {
      name: 'remove código longo de autenticação',
      text: 'PIX RECEBIDO 123456789012',
      expected: 'pix recebido',
    },
    { name: 'mantém número curto', text: 'Loja 24', expected: 'loja 24' },
    { name: 'remove código longo no meio', text: 'TED 987654321 Banco', expected: 'ted banco' },
  ];

  it.each(cases)('$name', ({ text, expected }) => {
    expect(normalizeDescription(text)).toBe(expected);
  });
});

describe('importação: duplicateKind', () => {
  it('marca certo pelo mesmo externalId, mesmo com outros campos diferentes', () => {
    const row = candidate({ day: '2026-02-01', description: 'Outro', amountCents: 100 });
    expect(duplicateKind(row, [MERCADO])).toBe('certain');
  });

  it('marca provável por dia, valor e descrição normalizada', () => {
    const row = candidate({
      description: 'MERCADO SAO JOSE',
      externalId: null,
    });
    expect(duplicateKind(row, [{ ...MERCADO, externalId: null }])).toBe('probable');
  });

  it('marca none quando muda o dia, o valor ou a descrição', () => {
    expect(duplicateKind(candidate({ day: '2026-01-16', externalId: null }), [MERCADO])).toBe(
      'none',
    );
    expect(duplicateKind(candidate({ amountCents: -4_591, externalId: null }), [MERCADO])).toBe(
      'none',
    );
    expect(duplicateKind(candidate({ description: 'Padaria', externalId: null }), [MERCADO])).toBe(
      'none',
    );
  });

  it('ignora linha com erro', () => {
    expect(duplicateKind(candidate({ error: 'invalid_date' }), [MERCADO])).toBe('none');
    expect(duplicateKind(MERCADO, [candidate({ error: 'invalid_amount' })])).toBe('none');
  });

  it('provável vence quando não há externalId, certo vence quando há os dois', () => {
    const row = candidate({ description: 'MERCADO SAO JOSE' });
    expect(duplicateKind(row, [MERCADO])).toBe('certain');
    expect(duplicateKind(row, [{ ...MERCADO, externalId: null }])).toBe('probable');
  });

  it('não trata descrição vazia como duplicado provável', () => {
    expect(probableKey(candidate({ description: '   ' }))).toBeNull();
    expect(duplicateKind(candidate({ description: ' ', externalId: null }), [MERCADO])).toBe(
      'none',
    );
  });
});

describe('importação: markDuplicates', () => {
  it('marca certo, provável e none em lote', () => {
    const existing: readonly DedupeCandidate[] = [
      MERCADO,
      {
        day: '2026-01-16',
        description: 'Padaria',
        amountCents: -500,
        externalId: null,
      },
    ];
    const rows: readonly DedupeCandidate[] = [
      candidate({ externalId: 'X1' }),
      {
        day: '2026-01-16',
        description: 'PADARIA',
        amountCents: -500,
        externalId: null,
      },
      { day: '2026-01-17', description: 'Feira', amountCents: -2_000, externalId: 'N1' },
    ];
    expect(markDuplicates(rows, existing)).toEqual(['certain', 'probable', 'none']);
  });

  it('cada lançamento existente consome no máximo uma linha do arquivo', () => {
    // Um `Uber 15,00` já na conta cobre uma das duas corridas do extrato; a segunda não é
    // duplicada da primeira (multiconjunto, não conjunto).
    const uber: DedupeCandidate = {
      day: '2026-01-10',
      description: 'Uber',
      amountCents: -1_500,
      externalId: null,
    };
    const rows: readonly DedupeCandidate[] = [{ ...uber }, { ...uber, description: 'UBER' }];
    expect(markDuplicates(rows, [uber])).toEqual(['probable', 'none']);
    expect(markDuplicates(rows, [uber, uber])).toEqual(['probable', 'probable']);
  });

  it('detecta duplicado dentro do próprio arquivo', () => {
    const rows: readonly DedupeCandidate[] = [
      { day: '2026-01-17', description: 'Feira', amountCents: -2_000, externalId: null },
      { day: '2026-01-17', description: 'FEIRA', amountCents: -2_000, externalId: null },
    ];
    expect(markDuplicates(rows)).toEqual(['none', 'probable']);
  });

  it('detecta externalId repetido dentro do próprio arquivo como certo', () => {
    const rows: readonly DedupeCandidate[] = [
      { day: '2026-01-17', description: 'Feira', amountCents: -2_000, externalId: 'F1' },
      { day: '2026-01-18', description: 'Outra', amountCents: 100, externalId: 'F1' },
    ];
    expect(markDuplicates(rows)).toEqual(['none', 'certain']);
  });

  it('marca none para linha com erro e para linha sem campos', () => {
    const rows: readonly DedupeCandidate[] = [
      { day: null, description: null, amountCents: null, error: 'invalid_date' },
      { day: '2026-01-17', description: null, amountCents: null, error: null },
    ];
    expect(markDuplicates(rows, [MERCADO])).toEqual(['none', 'none']);
  });

  it('aguenta lote grande sem comparação quadrática', () => {
    const existing: DedupeCandidate[] = [];
    const rows: DedupeCandidate[] = [];
    for (let index = 0; index < 5_000; index += 1) {
      const day = `2026-01-${String((index % 28) + 1).padStart(2, '0')}`;
      existing.push({
        day,
        description: `Existente ${String(index)}`,
        amountCents: -index - 1,
        externalId: `E${String(index)}`,
      });
      rows.push({
        day,
        description: `Novo ${String(index)}`,
        amountCents: index + 1,
        externalId: `N${String(index)}`,
      });
    }
    const states = markDuplicates(rows, existing);
    expect(states).toHaveLength(5_000);
    expect(states.every((state) => state === 'none')).toBe(true);
  });
});
