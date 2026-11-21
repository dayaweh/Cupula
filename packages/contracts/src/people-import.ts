import { z } from 'zod';
import { idSchema, LIMITS, timestampSchema } from './common.ts';
import {
  personDuplicateStateSchema,
  personPhotoReasonSchema,
  personPhotoStateSchema,
} from './people.ts';

export const PEOPLE_IMPORT_MAX_BYTES = 10 * 1024 * 1024;
export const PEOPLE_EXPORT_PHOTO_BYTES = 50 * 1024 * 1024;
export const PEOPLE_EXPORT_PEOPLE = LIMITS.peopleExportPeople;
export const PEOPLE_IMPORT_PREVIEW_TTL_MS = 15 * 60_000;
export const PEOPLE_IMPORT_PREVIEWS_PER_SESSION = 3;
export const PEOPLE_IMPORT_PREVIEWS_TOTAL = 6;

export const PEOPLE_IMPORT_CARDS = LIMITS.peopleImportContacts;
export const PEOPLE_IMPORT_PROPERTIES_PER_CARD = 200;
export const PEOPLE_IMPORT_MAX_LINE_LENGTH = 10_000;

export const PEOPLE_IMPORT_ROW_ERRORS = [
  'no_name',
  'invalid_name',
  'too_many_properties',
  'invalid_photo',
  'duplicate_property',
  'invalid_value',
] as const;
export const peopleImportRowErrorSchema = z.enum(PEOPLE_IMPORT_ROW_ERRORS);
export type PeopleImportRowError = z.infer<typeof peopleImportRowErrorSchema>;

const countSchema = z.int().min(0).max(PEOPLE_IMPORT_CARDS);

export const peopleImportPreviewTokenSchema = z
  .string()
  .min(16)
  .max(200)
  .regex(/^[A-Za-z0-9_-]+$/, 'Token de prévia inválido.');

const importBirthdaySchema = z.strictObject({
  month: z.int().min(1).max(12),
  day: z.int().min(1).max(31),
  year: z.int().min(LIMITS.peopleBirthYearMin).max(LIMITS.peopleBirthYearMax).nullable(),
});

export const peopleImportDuplicateOfSchema = z.union([
  z.strictObject({ personId: idSchema, name: z.string() }),
  z.strictObject({ line: z.int().min(1) }),
]);
export type PeopleImportDuplicateOf = z.infer<typeof peopleImportDuplicateOfSchema>;

export const peopleImportPreviewRowSchema = z
  .strictObject({
    line: z.int().min(1),
    name: z.string().max(LIMITS.peopleName).nullable(),
    nickname: z.string().max(LIMITS.peopleNickname).nullable(),
    company: z.string().max(LIMITS.peopleCompany).nullable(),
    emails: z.array(z.string().max(LIMITS.personEmail)).max(LIMITS.personEmails),
    phones: z.array(z.string().max(LIMITS.personPhone)).max(LIMITS.personPhones),
    birthday: importBirthdaySchema.nullable(),
    duplicate: personDuplicateStateSchema,
    duplicateOf: peopleImportDuplicateOfSchema.nullable(),
    photo: personPhotoStateSchema,
    photoReason: personPhotoReasonSchema.nullable(),
    error: peopleImportRowErrorSchema.nullable(),
    include: z.boolean(),
  })
  .superRefine((value, ctx) => {
    if (value.duplicate === 'none' && value.duplicateOf !== null) {
      ctx.addIssue({
        code: 'custom',
        path: ['duplicateOf'],
        message: 'Duplicado sem motivo não aponta origem.',
      });
    }
    if (value.duplicate !== 'none' && value.duplicateOf === null) {
      ctx.addIssue({
        code: 'custom',
        path: ['duplicateOf'],
        message: 'Duplicado precisa apontar a origem.',
      });
    }
    if (value.photoReason !== null && value.photo !== 'ignored') {
      ctx.addIssue({
        code: 'custom',
        path: ['photoReason'],
        message: 'Motivo só existe para foto ignorada.',
      });
    }
  });
export type PeopleImportPreviewRow = z.infer<typeof peopleImportPreviewRowSchema>;

export const peopleImportPreviewSchema = z.object({
  previewToken: peopleImportPreviewTokenSchema,
  fileName: z.string().max(255),
  totalCards: countSchema,
  duplicateCount: countSchema,
  errorCount: countSchema,
  ignoredPhotoCount: countSchema,
  rows: z.array(peopleImportPreviewRowSchema).max(PEOPLE_IMPORT_CARDS),
});
export type PeopleImportPreview = z.infer<typeof peopleImportPreviewSchema>;

export const peopleImportCommitRowSchema = z.strictObject({
  line: z.int().min(1),
  include: z.boolean(),
});
export type PeopleImportCommitRow = z.infer<typeof peopleImportCommitRowSchema>;

export const peopleImportCommitInputSchema = z.strictObject({
  previewToken: peopleImportPreviewTokenSchema,
  rows: z
    .array(peopleImportCommitRowSchema)
    .min(1)
    .max(PEOPLE_IMPORT_CARDS)
    .refine((rows) => new Set(rows.map((row) => row.line)).size === rows.length, 'Linha repetida.'),
});
export type PeopleImportCommitInput = z.infer<typeof peopleImportCommitInputSchema>;

export const peopleImportBatchSchema = z.object({
  id: idSchema,
  fileName: z.string().max(255),
  contactCount: countSchema,
  importedCount: countSchema,
  duplicateCount: countSchema,
  skippedCount: countSchema,
  createdAt: timestampSchema,
});
export type PeopleImportBatch = z.infer<typeof peopleImportBatchSchema>;

export const peopleExportQuerySchema = z.strictObject({
  photos: z
    .union([z.literal('0'), z.literal('1')])
    .default('1')
    .transform((value) => value === '1'),
  circleId: idSchema.optional(),
  tagId: idSchema.optional(),
  areaId: idSchema.optional(),
});
export type PeopleExportQuery = z.infer<typeof peopleExportQuerySchema>;
