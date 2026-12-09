import { z } from 'zod';
import { passwordInputSchema } from './auth.ts';
import { cursorSchema, idSchema, pageSchema, timestampSchema } from './common.ts';

export const MCP_LIMITS = Object.freeze({
  maxClients: 10,
  maxPendingApprovalsPerClient: 20,
  callsPerMinute: 120,
  maxItemsPerResponse: 50,
  maxNoteChars: 8_000,
  maxBodyBytes: 262_144,
  maxWriteBytes: 65_536,
  approvalTtlMs: 86_400_000,
  retentionDays: 90,
  authFailuresPerMinute: 20,
  authFailuresTotalPerMinute: 200,
});

export const MCP_MODULES = [
  'notes',
  'projects',
  'agenda',
  'goals',
  'finance',
  'people',
  'travel',
  'dreams',
  'journal',
] as const;
export type McpModule = (typeof MCP_MODULES)[number];
export const mcpModuleSchema = z.enum(MCP_MODULES);

export const MCP_CLIENT_SCOPES = ['read', 'write'] as const;
export const mcpClientScopeSchema = z.enum(MCP_CLIENT_SCOPES);
export type McpClientScope = (typeof MCP_CLIENT_SCOPES)[number];

const mcpClientNameSchema = z
  .string()
  .trim()
  .min(1, 'Dê um nome ao cliente.')
  .max(60, 'Use no máximo 60 caracteres.');

export const mcpClientSchema = z.object({
  id: idSchema,
  name: z.string().min(1).max(60),
  scope: mcpClientScopeSchema,
  createdAt: timestampSchema,
  lastUsedAt: timestampSchema.nullable(),
  revokedAt: timestampSchema.nullable(),
});
export type McpClient = z.infer<typeof mcpClientSchema>;

export const mcpClientCreateInputSchema = z.strictObject({
  name: mcpClientNameSchema,
  password: passwordInputSchema,
  scope: mcpClientScopeSchema.default('read'),
});
export type McpClientCreateInput = z.infer<typeof mcpClientCreateInputSchema>;

export const mcpClientCreatedSchema = mcpClientSchema.extend({
  token: z.string().min(1),
});
export type McpClientCreated = z.infer<typeof mcpClientCreatedSchema>;

export const mcpClientPatchInputSchema = z
  .strictObject({
    name: mcpClientNameSchema.optional(),
    scope: mcpClientScopeSchema.optional(),
    password: passwordInputSchema.optional(),
  })
  .superRefine((value, ctx) => {
    if (value.name === undefined && value.scope === undefined) {
      ctx.addIssue({ code: 'custom', message: 'Informe ao menos um campo.' });
    }
    if (value.scope === 'write' && value.password === undefined) {
      ctx.addIssue({
        code: 'custom',
        path: ['password'],
        message: 'Confirme a senha mestra para ligar a escrita.',
      });
    }
  });
export type McpClientPatchInput = z.infer<typeof mcpClientPatchInputSchema>;

export const MCP_APPROVAL_STATUSES = [
  'pending',
  'approved',
  'rejected',
  'expired',
  'executed',
  'failed',
] as const;
export const mcpApprovalStatusSchema = z.enum(MCP_APPROVAL_STATUSES);
export type McpApprovalStatus = (typeof MCP_APPROVAL_STATUSES)[number];

export const MCP_APPROVAL_PREVIEW_KEYS = [
  'titulo',
  'calendario',
  'ocorrencia',
  'inicio',
  'fim',
  'diaInteiro',
  'fuso',
  'local',
  'descricao',
  'repeticao',
  'lembretes',
] as const;
export const mcpApprovalPreviewFieldKeySchema = z.enum(MCP_APPROVAL_PREVIEW_KEYS);
export type McpApprovalPreviewFieldKey = (typeof MCP_APPROVAL_PREVIEW_KEYS)[number];

export const mcpApprovalPreviewSchema = z.object({
  fields: z.array(
    z.object({
      key: mcpApprovalPreviewFieldKeySchema,
      value: z.string(),
      changed: z.boolean().optional(),
    }),
  ),
});
export type McpApprovalPreview = z.infer<typeof mcpApprovalPreviewSchema>;

export const mcpApprovalSchema = z.object({
  id: idSchema,
  clientId: idSchema,
  clientName: z.string(),
  tool: z.string(),
  summary: z.string(),
  preview: mcpApprovalPreviewSchema.optional(),
  status: mcpApprovalStatusSchema,
  result: z.unknown().nullable(),
  createdAt: timestampSchema,
  expiresAt: timestampSchema,
  decidedAt: timestampSchema.nullable(),
});
export type McpApproval = z.infer<typeof mcpApprovalSchema>;

export const MCP_ACTIVITY_KINDS = ['write', 'read', 'approval'] as const;
export const mcpActivityKindSchema = z.enum(MCP_ACTIVITY_KINDS);
export type McpActivityKind = (typeof MCP_ACTIVITY_KINDS)[number];

export const MCP_ACCESS_OUTCOMES = ['ok', 'denied', 'error'] as const;
export const mcpAccessOutcomeSchema = z.enum(MCP_ACCESS_OUTCOMES);
export type McpAccessOutcome = (typeof MCP_ACCESS_OUTCOMES)[number];

export const mcpActivityItemSchema = z.object({
  id: idSchema,
  kind: mcpActivityKindSchema,
  clientId: idSchema,
  clientName: z.string(),
  tool: z.string(),
  summary: z.string(),
  title: z.string().nullable(),
  entityType: z.string().nullable(),
  entityId: idSchema.nullable(),
  linkable: z.boolean(),
  outcome: mcpAccessOutcomeSchema.nullable(),
  undoable: z.boolean(),
  createdAt: timestampSchema,
});
export type McpActivityItem = z.infer<typeof mcpActivityItemSchema>;

export const mcpClientListSchema = z.object({ items: z.array(mcpClientSchema) });
export type McpClientList = z.infer<typeof mcpClientListSchema>;

export const mcpApprovalQuerySchema = z.strictObject({
  status: mcpApprovalStatusSchema.optional(),
});
export type McpApprovalQuery = z.infer<typeof mcpApprovalQuerySchema>;

export const mcpApprovalListSchema = z.object({ items: z.array(mcpApprovalSchema) });
export type McpApprovalList = z.infer<typeof mcpApprovalListSchema>;

export const mcpActivityQuerySchema = z.strictObject({
  clientId: idSchema.optional(),
  kind: mcpActivityKindSchema.optional(),
  cursor: cursorSchema.optional(),
});
export type McpActivityQuery = z.infer<typeof mcpActivityQuerySchema>;

export const mcpActivityPageSchema = pageSchema(mcpActivityItemSchema);
export type McpActivityPage = z.infer<typeof mcpActivityPageSchema>;

export const mcpConnectionSchema = z.object({
  port: z.number().int().min(1).max(65_535),
  bridgePath: z.string().min(1),
});
export type McpConnection = z.infer<typeof mcpConnectionSchema>;
