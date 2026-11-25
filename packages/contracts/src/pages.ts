import { z } from 'zod';
import { dreamRefSchema, idSchema } from './common.ts';
import { eventSummarySchema } from './events.ts';
import { projectPaletteSchema } from './projects.ts';
import { reminderSchema } from './reminders.ts';
import { taskSummarySchema } from './tasks.ts';

export const PAGE_ATTACHED_LIMIT = 50;

export const pageAttachedLinkSchema = z.object({
  id: idSchema,
  title: z.string(),
  pageId: idSchema,
  archived: z.boolean(),
});
export type PageAttachedLink = z.infer<typeof pageAttachedLinkSchema>;

export const pageAttachedProjectSchema = z.object({
  id: idSchema,
  cupolaId: idSchema,
  name: z.string().min(1),
  palette: projectPaletteSchema,
});
export type PageAttachedProject = z.infer<typeof pageAttachedProjectSchema>;

export const pageAttachedPersonSchema = z.object({
  id: idSchema,
  name: z.string().min(1),
  photoFileId: idSchema.nullable(),
});
export type PageAttachedPerson = z.infer<typeof pageAttachedPersonSchema>;

export const pageAttachedSchema = z.object({
  tasks: z.array(taskSummarySchema).max(PAGE_ATTACHED_LIMIT),
  events: z.array(eventSummarySchema).max(PAGE_ATTACHED_LIMIT),
  reminders: z.array(reminderSchema).max(PAGE_ATTACHED_LIMIT),
  habits: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  goals: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  financeAccounts: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  financeTransactions: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  financeRecurrences: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  project: pageAttachedProjectSchema.nullable().default(null),
  person: pageAttachedPersonSchema.nullable().optional(),
  travelTrip: z
    .object({ id: idSchema, name: z.string().max(120) })
    .nullable()
    .optional(),
  dreams: z.array(dreamRefSchema).max(PAGE_ATTACHED_LIMIT).optional(),
});
export type PageAttached = z.infer<typeof pageAttachedSchema>;
