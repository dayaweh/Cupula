import { z } from 'zod';
import { idSchema } from './common.ts';
import { eventSummarySchema } from './events.ts';
import { projectPaletteSchema } from './projects.ts';
import { reminderSchema } from './reminders.ts';
import { taskSummarySchema } from './tasks.ts';

/**
 * `GET /pages/:id/attached` (contrato da fase 2, seções 2.13, 4.7 e 5.5; fase 4, I5): o que
 * está preso à nota pelo `page_id` — tarefas, eventos, hábitos e metas — e os lembretes
 * presos a ela por `entity_type` `page`, até 50 de cada. A rotina também guarda `page_id`
 * (3.1), mas o painel da nota lista só as fontes que o contrato fixa.
 */
export const PAGE_ATTACHED_LIMIT = 50;

/**
 * Item de hábito ou meta no painel: o suficiente para o título e o link para o detalhe. O
 * item arquivado continua preso à nota e vem marcado — mesmo tratamento da tarefa concluída.
 */
export const pageAttachedLinkSchema = z.object({
  id: idSchema,
  title: z.string(),
  pageId: idSchema,
  archived: z.boolean(),
});
export type PageAttachedLink = z.infer<typeof pageAttachedLinkSchema>;

/**
 * Projeto ligado à nota de cúpula (fase 6, 4.5): o painel mostra o atalho para o projeto que
 * a acompanha. O membro já vê o projeto no detalhe dele; aqui vão só identificação, nome e
 * paleta, sem contadores — a tela não recalcula nada do projeto.
 */
export const pageAttachedProjectSchema = z.object({
  id: idSchema,
  cupolaId: idSchema,
  name: z.string().min(1),
  palette: projectPaletteSchema,
});
export type PageAttachedProject = z.infer<typeof pageAttachedProjectSchema>;

export const pageAttachedSchema = z.object({
  tasks: z.array(taskSummarySchema).max(PAGE_ATTACHED_LIMIT),
  events: z.array(eventSummarySchema).max(PAGE_ATTACHED_LIMIT),
  reminders: z.array(reminderSchema).max(PAGE_ATTACHED_LIMIT),
  /** Fase 4 (I5): hábito e meta ligados à nota. Resposta antiga vale como lista vazia. */
  habits: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  goals: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  /**
   * Fase 5 (I4): conta, lançamento e recorrência presos à nota pelo `page_id`. O título é o
   * nome da conta ou a descrição do lançamento/recorrência; `archived` marca conta arquivada
   * e é sempre falso nos outros dois. Resposta antiga vale como lista vazia.
   */
  financeAccounts: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  financeTransactions: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  financeRecurrences: z.array(pageAttachedLinkSchema).max(PAGE_ATTACHED_LIMIT).default([]),
  /**
   * Fase 6 (4.5): o projeto ligado à nota (`projects.page_id`), ou nulo na página pessoal e
   * na nota sem projeto. Padrão nulo para a resposta da fase 1 continuar válida.
   */
  project: pageAttachedProjectSchema.nullable().default(null),
});
export type PageAttached = z.infer<typeof pageAttachedSchema>;
