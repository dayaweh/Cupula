import { z } from 'zod';
import { idSchema, timestampSchema } from './common.ts';

export const SERVER_STATES = ['uninitialized', 'sealed', 'open'] as const;
export const serverStateSchema = z.enum(SERVER_STATES);
export type ServerState = z.infer<typeof serverStateSchema>;

/** `GET /status`. */
export const statusSchema = z.object({
  state: serverStateSchema,
  authenticated: z.boolean(),
  locked: z.boolean(),
  version: z.string(),
});
export type Status = z.infer<typeof statusSchema>;

export const JOB_STATUSES = ['pending', 'running', 'done', 'failed'] as const;
export const jobStatusSchema = z.enum(JOB_STATUSES);
export type JobStatus = z.infer<typeof jobStatusSchema>;

export const jobSchema = z.object({
  id: idSchema,
  kind: z.string(),
  status: jobStatusSchema,
  runAt: timestampSchema,
  attempts: z.int().min(0),
  lastError: z.string().nullable(),
  lockedAt: timestampSchema.nullable(),
  finishedAt: timestampSchema.nullable(),
  createdAt: timestampSchema,
  updatedAt: timestampSchema,
});
export type Job = z.infer<typeof jobSchema>;

/** `GET /system/jobs`. */
export const jobListSchema = z.object({ items: z.array(jobSchema) });
export type JobList = z.infer<typeof jobListSchema>;
