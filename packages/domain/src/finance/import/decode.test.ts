import { FINANCE_IMPORT_MAX_BYTES } from '@cupula/contracts';
import { describe, expect, it } from 'vitest';
import { decodeImportText, decodeTextFile, ImportFileError } from './decode.ts';

const utf8 = new TextEncoder();

const WINDOWS_1252_CODES: Readonly<Record<string, number>> = {
  '€': 0x80,
  '–': 0x96,
  '“': 0x93,
  '”': 0x94,
  '•': 0x95,
};

function windows1252Bytes(text: string): Uint8Array {
  const bytes: number[] = [];
  for (const char of text) {
    const mapped = WINDOWS_1252_CODES[char];
    if (mapped !== undefined) {
      bytes.push(mapped);
      continue;
    }
    const code = char.codePointAt(0) ?? 0;
    if (code > 0xff) {
      throw new Error('O caso de teste precisa caber no Windows-1252.');
    }
    bytes.push(code);
  }
  return new Uint8Array(bytes);
}

function expectFileError(run: () => string, reason: string): void {
  try {
    run();
  } catch (error) {
    expect(error).toBeInstanceOf(ImportFileError);
    if (error instanceof ImportFileError) {
      expect(error.reason).toBe(reason);
      expect(error.message.length).toBeGreaterThan(0);
      return;
    }
  }
  throw new Error('Era esperado um ImportFileError.');
}

describe('importação: decodeTextFile compartilhado', () => {
  it('usa o teto e a mensagem de quem chama', () => {
    expect(decodeTextFile(utf8.encode('abc'), { maxBytes: 3 })).toBe('abc');
    expect(() =>
      decodeTextFile(new Uint8Array(4).fill(0x61), {
        maxBytes: 3,
        tooLargeMessage: 'O vCard passa do limite.',
      }),
    ).toThrow('O vCard passa do limite.');
    expectFileError(
      () => decodeTextFile(new Uint8Array(4).fill(0x61), { maxBytes: 3 }),
      'too_large',
    );
    expectFileError(() => decodeTextFile(new Uint8Array([0x61, 0x00]), { maxBytes: 3 }), 'binary');
  });
});

describe('importação: decodeImportText', () => {
  it('decodifica UTF-8 sem BOM', () => {
    expect(decodeImportText(utf8.encode('Data;Descrição\n15/01/2026;Mercado'))).toBe(
      'Data;Descrição\n15/01/2026;Mercado',
    );
  });

  it('descarta o BOM UTF-8', () => {
    const body = utf8.encode('Data;Descrição');
    const withBom = new Uint8Array(body.length + 3);
    withBom.set([0xef, 0xbb, 0xbf], 0);
    withBom.set(body, 3);
    expect(decodeImportText(withBom)).toBe('Data;Descrição');
  });

  it('cai para Windows-1252 quando o UTF-8 é inválido', () => {
    expect(decodeImportText(windows1252Bytes('Descrição;Ação;Endereço'))).toBe(
      'Descrição;Ação;Endereço',
    );
  });

  it('mapeia os caracteres altos do Windows-1252 e não deixa caractere de substituição', () => {
    const text = decodeImportText(windows1252Bytes('€ 10,00 – “Centro” •'));
    expect(text).toBe('€ 10,00 – “Centro” •');
    expect(text).not.toContain('\ufffd');
  });

  it('nos bytes sem caractere no Windows-1252 mantém o mesmo caractere do Latin-1', () => {
    const bytes = new Uint8Array([0x80, 0x81, 0x8d, 0x8f, 0x90, 0x9d, 0xa0]);
    expect(decodeImportText(bytes)).toBe('€\u0081\u008d\u008f\u0090\u009d\u00a0');
  });

  it('mantém o texto vazio como texto vazio', () => {
    expect(decodeImportText(new Uint8Array(0))).toBe('');
  });

  it('recusa byte nulo como conteúdo binário', () => {
    expectFileError(() => decodeImportText(new Uint8Array([0x44, 0x00, 0x61])), 'binary');
  });

  it('aceita arquivo exatamente no teto de 5 MB', () => {
    const bytes = new Uint8Array(FINANCE_IMPORT_MAX_BYTES);
    bytes.fill(0x61);
    expect(decodeImportText(bytes)).toHaveLength(FINANCE_IMPORT_MAX_BYTES);
  });

  it('recusa acima de 5 MB antes de decodificar, mesmo com byte nulo', () => {
    const bytes = new Uint8Array(FINANCE_IMPORT_MAX_BYTES + 1);
    expectFileError(() => decodeImportText(bytes), 'too_large');
  });
});
