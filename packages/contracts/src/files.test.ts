import { describe, expect, it } from 'vitest';
import { fileUploadFieldsSchema } from './files.ts';

const PAGE_ID = '01234567-89ab-7def-8123-456789abcdef';

describe('fileUploadFieldsSchema', () => {
  it('sem campos: upload avulso é válido', () => {
    expect(fileUploadFieldsSchema.parse({})).toEqual({});
  });

  it('aceita originalName e pageId (UUID em minúsculas)', () => {
    expect(fileUploadFieldsSchema.parse({ originalName: 'foto.png', pageId: PAGE_ID })).toEqual({
      originalName: 'foto.png',
      pageId: PAGE_ID,
    });
    expect(fileUploadFieldsSchema.parse({ pageId: PAGE_ID })).toEqual({ pageId: PAGE_ID });
  });

  it('recusa pageId que não é UUID (maiúsculo, traversal, vazio, nulo)', () => {
    for (const pageId of [
      'ABC',
      '01234567-89AB-7DEF-8123-456789ABCDEF',
      '..%2F..%2Fcupula.db',
      '',
      null,
      123,
    ]) {
      expect(fileUploadFieldsSchema.safeParse({ pageId }).success).toBe(false);
    }
  });

  it('recusa campo extra e nome acima do teto', () => {
    expect(fileUploadFieldsSchema.safeParse({ pageId: PAGE_ID, caminho: 'C:/' }).success).toBe(
      false,
    );
    expect(fileUploadFieldsSchema.safeParse({ originalName: 'a'.repeat(4_097) }).success).toBe(
      false,
    );
  });

  it('aceita transactionId e recusa nota e lançamento no mesmo envio (I7)', () => {
    expect(fileUploadFieldsSchema.parse({ transactionId: PAGE_ID })).toEqual({
      transactionId: PAGE_ID,
    });
    expect(
      fileUploadFieldsSchema.safeParse({ pageId: PAGE_ID, transactionId: PAGE_ID }).success,
    ).toBe(false);
    expect(fileUploadFieldsSchema.safeParse({ transactionId: 'nao-e-id' }).success).toBe(false);
  });
});
