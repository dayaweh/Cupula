import { describe, expect, it } from 'vitest';
import {
  LIMITS,
  PEOPLE_EXPORT_PEOPLE,
  PEOPLE_EXPORT_PHOTO_BYTES,
  PEOPLE_IMPORT_MAX_BYTES,
  PEOPLE_IMPORT_PREVIEWS_PER_SESSION,
  PEOPLE_IMPORT_PREVIEWS_TOTAL,
  PEOPLE_IMPORT_PREVIEW_TTL_MS,
  PERSON_DUP_REASONS,
  PERSON_DUPLICATE_STATES,
  PERSON_PHOTO_REASONS,
  PEOPLE_IMPORT_ROW_ERRORS,
  PERSON_PHOTO_STATES,
  peopleExportQuerySchema,
  peopleImportBatchSchema,
  peopleImportCommitInputSchema,
  peopleImportPreviewRowSchema,
  peopleImportPreviewSchema,
  peopleImportPreviewTokenSchema,
  personPhotoReasonSchema,
} from './index.ts';

const ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e5f';
const OTHER_ID = '01938f3e-7b2a-7c41-9d3e-5a1b2c3d4e60';
const TOKEN = 'abcDEF123_-xyzABC'; // scan-secrets: allow (token de prévia fictício)

const row = {
  line: 2,
  name: 'Helena Prado',
  nickname: 'Hel',
  company: 'Prado Arquitetura',
  emails: ['helena@exemplo.com'],
  phones: ['11987654321'],
  birthday: { month: 11, day: 12, year: 1992 },
  duplicate: 'none',
  duplicateOf: null,
  photo: 'kept',
  photoReason: null,
  error: null,
  include: true,
};

describe('vCard — listas e tetos (2.9 e 5.7)', () => {
  it('as listas de duplicado, foto e erro são fechadas', () => {
    expect(PERSON_DUP_REASONS).toEqual(['email', 'phone', 'name']);
    expect(PERSON_DUPLICATE_STATES).toEqual(['none', 'email', 'phone', 'name']);
    expect(PERSON_PHOTO_STATES).toEqual(['none', 'kept', 'ignored']);
    expect(PERSON_PHOTO_REASONS).toEqual(['not_image', 'not_square', 'too_large']);
    expect(PEOPLE_IMPORT_ROW_ERRORS).toEqual([
      'no_name',
      'invalid_name',
      'too_many_properties',
      'invalid_photo',
      'duplicate_property',
      'invalid_value',
    ]);
    expect(personPhotoReasonSchema.safeParse('not_square').success).toBe(true);
    expect(personPhotoReasonSchema.safeParse('svg').success).toBe(false);
  });

  it('o arquivo tem 10 MiB, TTL de 15 min e prévias presas à sessão', () => {
    expect(PEOPLE_IMPORT_MAX_BYTES).toBe(10 * 1024 * 1024);
    expect(PEOPLE_IMPORT_PREVIEW_TTL_MS).toBe(15 * 60_000);
    expect(PEOPLE_IMPORT_PREVIEWS_PER_SESSION).toBe(3);
    expect(PEOPLE_IMPORT_PREVIEWS_TOTAL).toBe(6);
    expect(PEOPLE_EXPORT_PEOPLE).toBe(LIMITS.peopleExportPeople);
    expect(PEOPLE_EXPORT_PEOPLE).toBe(1_000);
    expect(PEOPLE_EXPORT_PHOTO_BYTES).toBe(50 * 1024 * 1024);
    expect(LIMITS.peopleImportContacts).toBe(2_000);
  });

  it('o token da prévia é opaco, mas com forma segura', () => {
    expect(peopleImportPreviewTokenSchema.safeParse(TOKEN).success).toBe(true);
    expect(peopleImportPreviewTokenSchema.safeParse('curto').success).toBe(false);
    expect(peopleImportPreviewTokenSchema.safeParse('abcdefgh ijklmnop').success).toBe(false);
    expect(peopleImportPreviewTokenSchema.safeParse('/'.repeat(20)).success).toBe(false);
  });
});

describe('vCard — prévia (2.9)', () => {
  it('a linha traz nome, apelido, empresa, contatos, aniversário e estados', () => {
    expect(peopleImportPreviewRowSchema.safeParse(row).success).toBe(true);
    expect(
      peopleImportPreviewRowSchema.safeParse({
        ...row,
        name: null,
        nickname: null,
        company: null,
        emails: [],
        phones: [],
        birthday: null,
        photo: 'none',
        error: 'no_name',
        include: false,
      }).success,
    ).toBe(true);
    expect(peopleImportPreviewRowSchema.safeParse({ ...row, duplicate: 'both' }).success).toBe(
      false,
    );
    expect(peopleImportPreviewRowSchema.safeParse({ ...row, photo: 'cropped' }).success).toBe(
      false,
    );
    expect(peopleImportPreviewRowSchema.safeParse({ ...row, error: 'linha 2' }).success).toBe(
      false,
    );
    expect(peopleImportPreviewRowSchema.safeParse({ ...row, name: 'a'.repeat(121) }).success).toBe(
      false,
    );
    expect(peopleImportPreviewRowSchema.safeParse({ ...row, line: 0 }).success).toBe(false);
  });

  it('a foto ignorada traz o motivo e a mantida não', () => {
    expect(
      peopleImportPreviewRowSchema.safeParse({ ...row, photo: 'ignored', photoReason: 'too_large' })
        .success,
    ).toBe(true);
    expect(
      peopleImportPreviewRowSchema.safeParse({ ...row, photo: 'kept', photoReason: 'too_large' })
        .success,
    ).toBe(false);
    expect(
      peopleImportPreviewRowSchema.safeParse({ ...row, photo: 'ignored', photoReason: null })
        .success,
    ).toBe(true);
  });

  it('o duplicado aponta para uma pessoa existente ou para um cartão do arquivo', () => {
    expect(
      peopleImportPreviewRowSchema.safeParse({
        ...row,
        duplicate: 'email',
        duplicateOf: { personId: OTHER_ID, name: 'Helena Prado' },
        include: false,
      }).success,
    ).toBe(true);
    expect(
      peopleImportPreviewRowSchema.safeParse({
        ...row,
        duplicate: 'name',
        duplicateOf: { line: 1 },
        include: false,
      }).success,
    ).toBe(true);
    expect(
      peopleImportPreviewRowSchema.safeParse({
        ...row,
        duplicate: 'email',
        include: false,
      }).success,
    ).toBe(false);
    expect(
      peopleImportPreviewRowSchema.safeParse({
        ...row,
        duplicate: 'none',
        duplicateOf: { line: 1 },
      }).success,
    ).toBe(false);
  });

  it('a prévia soma cartões, duplicados, erros e fotos ignoradas', () => {
    const preview = {
      previewToken: TOKEN,
      fileName: 'contatos.vcf',
      totalCards: 2,
      duplicateCount: 1,
      errorCount: 0,
      ignoredPhotoCount: 1,
      rows: [
        row,
        { ...row, line: 8, duplicate: 'phone', duplicateOf: { line: 2 }, include: false },
      ],
    };
    expect(peopleImportPreviewSchema.safeParse(preview).success).toBe(true);
    expect(
      peopleImportPreviewSchema.safeParse({
        ...preview,
        rows: Array.from({ length: LIMITS.peopleImportContacts + 1 }, (_, index) => ({
          ...row,
          line: index + 1,
        })),
      }).success,
    ).toBe(false);
    expect(
      peopleImportPreviewSchema.safeParse({ ...preview, fileName: 'a'.repeat(256) }).success,
    ).toBe(false);
    expect(peopleImportPreviewSchema.safeParse({ ...preview, totalCards: -1 }).success).toBe(false);
  });
});

describe('vCard — confirmação e lote (2.9)', () => {
  it('confirmar envia linha e incluir, uma vez cada', () => {
    const commit = {
      previewToken: TOKEN,
      rows: [
        { line: 2, include: true },
        { line: 8, include: false },
      ],
    };
    expect(peopleImportCommitInputSchema.safeParse(commit).success).toBe(true);
    expect(
      peopleImportCommitInputSchema.safeParse({
        ...commit,
        rows: [
          { line: 2, include: true },
          { line: 2, include: false },
        ],
      }).success,
    ).toBe(false);
    expect(peopleImportCommitInputSchema.safeParse({ ...commit, rows: [] }).success).toBe(false);
    expect(
      peopleImportCommitInputSchema.safeParse({
        ...commit,
        rows: Array.from({ length: LIMITS.peopleImportContacts + 1 }, (_, index) => ({
          line: index + 1,
          include: true,
        })),
      }).success,
    ).toBe(false);
    expect(
      peopleImportCommitInputSchema.safeParse({
        ...commit,
        rows: [{ line: 2, include: true, name: 'Helena' }],
      }).success,
    ).toBe(false);
  });

  it('o lote traz os contadores e o nome seguro do arquivo', () => {
    const batch = {
      id: ID,
      fileName: 'contatos.vcf',
      contactCount: 10,
      importedCount: 8,
      duplicateCount: 2,
      skippedCount: 2,
      createdAt: 1,
    };
    expect(peopleImportBatchSchema.safeParse(batch).success).toBe(true);
    expect(peopleImportBatchSchema.safeParse({ ...batch, importedCount: -1 }).success).toBe(false);
    expect(peopleImportBatchSchema.safeParse({ ...batch, fileName: 'a'.repeat(256) }).success).toBe(
      false,
    );
  });

  it('a exportação aceita fotos 0/1, filtros e nada de campo extra', () => {
    expect(peopleExportQuerySchema.parse({})).toEqual({ photos: true });
    expect(peopleExportQuerySchema.parse({ photos: '0' })).toEqual({ photos: false });
    expect(peopleExportQuerySchema.parse({ photos: '1' })).toEqual({ photos: true });
    expect(
      peopleExportQuerySchema.parse({ photos: '1', circleId: ID, tagId: OTHER_ID, areaId: ID }),
    ).toEqual({ photos: true, circleId: ID, tagId: OTHER_ID, areaId: ID });
    expect(peopleExportQuerySchema.safeParse({ photos: '2' }).success).toBe(false);
    expect(peopleExportQuerySchema.safeParse({ photos: 'sim' }).success).toBe(false);
    expect(peopleExportQuerySchema.safeParse({ circleId: 'familia' }).success).toBe(false);
    expect(peopleExportQuerySchema.safeParse({ limit: 10 }).success).toBe(false);
  });
});
