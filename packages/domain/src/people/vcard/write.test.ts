import { describe, expect, it } from 'vitest';
import { ConflictError } from '../../errors.ts';
import { parseVCard } from './parse.ts';
import type { VCardExportPerson } from './write.ts';
import { writeVCard } from './write.ts';

function png(width: number, height: number): Buffer {
  const bytes = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.writeUInt32BE(13, 8);
  bytes.write('IHDR', 12, 'ascii');
  bytes.writeUInt32BE(width, 16);
  bytes.writeUInt32BE(height, 20);
  bytes[24] = 8;
  bytes[25] = 6;
  return bytes;
}

function helena(patch: Partial<VCardExportPerson> = {}): VCardExportPerson {
  return {
    name: 'Helena Prado',
    nickname: 'Hel',
    emails: [{ label: 'work', address: 'helena@example.com' }],
    phones: [{ label: 'cel', number: '+55 11 98765-4321' }],
    links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
    company: 'Ateliê',
    role: 'Arquiteta',
    metWhere: 'Conheci no trabalho',
    birthday: { month: 11, day: 12, year: 1992 },
    ...patch,
  };
}

function physicalLines(text: string): string[] {
  return text.split('\r\n');
}

describe('vCard: writeVCard', () => {
  it('escreve um cartão 3.0 em CRLF, sem BOM, na ordem das propriedades', () => {
    expect(writeVCard([helena()])).toBe(
      [
        'BEGIN:VCARD',
        'VERSION:3.0',
        'FN:Helena Prado',
        'N:;Helena Prado;;;',
        'NICKNAME:Hel',
        'BDAY:1992-11-12',
        'EMAIL;TYPE=work:helena@example.com',
        'TEL;TYPE=cel:+55 11 98765-4321',
        'ORG:Ateliê',
        'TITLE:Arquiteta',
        'URL;TYPE=Instagram:https://instagram.com/helena',
        'NOTE:Conheci no trabalho',
        'END:VCARD',
        '',
      ].join('\r\n'),
    );
  });

  it('sem ano, o BDAY sai só com mês e dia', () => {
    const text = writeVCard([helena({ birthday: { month: 11, day: 12, year: null } })]);
    expect(text).toContain('BDAY:--11-12\r\n');
  });

  it('sem foto não escreve PHOTO', () => {
    expect(writeVCard([helena()])).not.toContain('PHOTO');
  });

  it('escreve a foto em base64 quando photos está ligado e a omite quando desligado', () => {
    const photo = { bytes: png(100, 100), mime: 'image/png' };
    const withPhoto = writeVCard([helena({ photo })]);
    expect(withPhoto).toContain('PHOTO;ENCODING=b:');
    const without = writeVCard([helena({ photo })], { photos: false });
    expect(without).not.toContain('PHOTO');
  });

  it('escapa barra, ponto e vírgula, vírgula e quebra de linha', () => {
    const text = writeVCard([helena({ name: 'Helena, Prado; Silva\\' })]);
    expect(text).toContain('FN:Helena\\, Prado\\; Silva\\\\');
  });

  it('nome com CRLF não cria propriedade nova', () => {
    const text = writeVCard([helena({ name: 'Helena\r\nEMAIL:evil@example.com', emails: [] })]);
    expect(physicalLines(text).some((line) => line.startsWith('EMAIL:'))).toBe(false);
    const parsed = parseVCard(text).cards[0];
    expect(parsed?.name).toBe('Helena EMAIL:evil@example.com');
    expect(parsed?.emails).toEqual([]);
  });

  it('remove caractere de controle e marca de direção', () => {
    const text = writeVCard([helena({ name: 'Hel\u0001ena\u202EPrado' })]);
    expect(text).toContain('FN:HelenaPrado\r\n');
  });

  it('dobra a linha em 75 octetos sem partir caractere UTF-8', () => {
    const name = 'Helena '.repeat(20) + 'Prado';
    const text = writeVCard([helena({ name })]);
    const lines = physicalLines(text);
    for (const line of lines) {
      expect(Buffer.byteLength(line, 'utf8')).toBeLessThanOrEqual(75);
    }
    expect(parseVCard(text).cards[0]?.name).toBe(name.trim());
  });

  it('produz ida e volta com todos os campos lidos', () => {
    const source = helena({
      photo: { bytes: png(100, 100), mime: 'image/png' },
    });
    const text = writeVCard([source]);
    const parsed = parseVCard(text).cards[0];
    expect(parsed).toMatchObject({
      name: 'Helena Prado',
      nickname: 'Hel',
      company: 'Ateliê',
      role: 'Arquiteta',
      emails: [{ label: 'work', address: 'helena@example.com' }],
      phones: [{ label: 'cel', number: '+55 11 98765-4321' }],
      links: [{ label: 'Instagram', url: 'https://instagram.com/helena' }],
      birthday: { month: 11, day: 12, year: 1992 },
      photoState: 'kept',
      error: null,
    });
  });

  it('escreve vários cartões em sequência', () => {
    const text = writeVCard([helena(), helena({ name: 'Tomás Rivera', nickname: null })]);
    expect(parseVCard(text).cards.map((item) => item.name)).toEqual([
      'Helena Prado',
      'Tomás Rivera',
    ]);
  });

  it('recusa mais de 1 000 pessoas e mais de 50 MiB de fotos', () => {
    const people = Array.from({ length: 1_001 }, () => helena());
    expect(() => writeVCard(people)).toThrow(ConflictError);
    const photo = { bytes: new Uint8Array(60), mime: 'image/png' };
    expect(() => writeVCard([helena({ photo })], { maxTotalPhotoBytes: 10 })).toThrow(
      ConflictError,
    );
  });
});
