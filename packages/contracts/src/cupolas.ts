import { z } from 'zod';
import { idSchema, LIMITS, singleLineText } from './common.ts';

export const CUPOLA_ROLES = ['owner', 'editor', 'viewer'] as const;
export const cupolaRoleSchema = z.enum(CUPOLA_ROLES);
export type CupolaRole = z.infer<typeof cupolaRoleSchema>;

const revisionSchema = z.int().min(1);

const cupolaNameSchema = singleLineText(LIMITS.cupolaName);

export const cupolaSummarySchema = z.object({
  id: idSchema,
  name: z.string(),
  isPersonal: z.boolean(),
  role: cupolaRoleSchema,
  memberCount: z.int().min(0),
  projectCount: z.int().min(0),
  revision: z.int(),
});
export type CupolaSummary = z.infer<typeof cupolaSummarySchema>;

export const cupolaListSchema = z.object({
  items: z.array(cupolaSummarySchema).max(LIMITS.cupolas),
});
export type CupolaList = z.infer<typeof cupolaListSchema>;

export const cupolaMemberSchema = z.object({
  userId: idSchema,
  displayName: z.string(),
  role: cupolaRoleSchema,
  revision: z.int(),
});
export type CupolaMember = z.infer<typeof cupolaMemberSchema>;

export const cupolaMemberListSchema = z.object({
  items: z.array(cupolaMemberSchema).max(LIMITS.cupolaMembers),
});
export type CupolaMemberList = z.infer<typeof cupolaMemberListSchema>;

export const cupolaCreateInputSchema = z.strictObject({ name: cupolaNameSchema });
export type CupolaCreateInput = z.infer<typeof cupolaCreateInputSchema>;

export const cupolaRenameInputSchema = z.strictObject({
  baseRevision: revisionSchema,
  name: cupolaNameSchema,
});
export type CupolaRenameInput = z.infer<typeof cupolaRenameInputSchema>;

export const cupolaMemberRoleInputSchema = z.strictObject({
  baseRevision: revisionSchema,
  role: cupolaRoleSchema,
});
export type CupolaMemberRoleInput = z.infer<typeof cupolaMemberRoleInputSchema>;

export const cupolaDeleteResultSchema = z.object({ ok: z.literal(true) });
export type CupolaDeleteResult = z.infer<typeof cupolaDeleteResultSchema>;
