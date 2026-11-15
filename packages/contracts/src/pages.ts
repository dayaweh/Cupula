import { z } from 'zod';
import { eventSummarySchema } from './events.ts';
import { reminderSchema } from './reminders.ts';
import { taskSummarySchema } from './tasks.ts';

/**
 * `GET /pages/:id/attached` (contrato da fase 2, seções 2.13, 4.7 e 5.5): o que está preso à
 * nota pelo `page_id` — tarefas e eventos — e os lembretes presos a ela por `entity_type`
 * `page`. A rotina também guarda `page_id` (3.1), mas o painel da nota lista só as três
 * fontes que o contrato fixa, até 50 de cada (2.13).
 */
export const PAGE_ATTACHED_LIMIT = 50;

export const pageAttachedSchema = z.object({
  tasks: z.array(taskSummarySchema).max(PAGE_ATTACHED_LIMIT),
  events: z.array(eventSummarySchema).max(PAGE_ATTACHED_LIMIT),
  reminders: z.array(reminderSchema).max(PAGE_ATTACHED_LIMIT),
});
export type PageAttached = z.infer<typeof pageAttachedSchema>;
