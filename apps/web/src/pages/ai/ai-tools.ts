import type { MessageKey } from '@cupula/i18n';
import type { AreaId } from '@cupula/ui';
import { CalendarDays, NotebookPen, SquareCheck, ShieldAlert, type LucideIcon } from 'lucide-react';

export type ApprovalTone = 'danger' | 'positive';

export interface ApprovalToolInfo {
  readonly kind: MessageKey;
  readonly detail: MessageKey;
  readonly consequence: MessageKey;
  readonly tone: ApprovalTone;
  readonly area: AreaId;
  readonly icon: LucideIcon;
}

const TOOLS: Readonly<Record<string, ApprovalToolInfo>> = {
  apagar_tarefa: {
    kind: 'ai.approvals.kinds.deleteTask',
    detail: 'ai.approvals.details.apagar_tarefa',
    consequence: 'ai.approvals.consequences.apagar_tarefa',
    tone: 'danger',
    area: 'projects',
    icon: SquareCheck,
  },
  apagar_nota: {
    kind: 'ai.approvals.kinds.deleteNote',
    detail: 'ai.approvals.details.apagar_nota',
    consequence: 'ai.approvals.consequences.apagar_nota',
    tone: 'danger',
    area: 'notes',
    icon: NotebookPen,
  },
  apagar_evento: {
    kind: 'ai.approvals.kinds.deleteEvent',
    detail: 'ai.approvals.details.apagar_evento',
    consequence: 'ai.approvals.consequences.apagar_evento',
    tone: 'danger',
    area: 'calendar',
    icon: CalendarDays,
  },
  criar_evento: {
    kind: 'ai.approvals.kinds.outside',
    detail: 'ai.approvals.details.criar_evento',
    consequence: 'ai.approvals.consequences.criar_evento',
    tone: 'positive',
    area: 'calendar',
    icon: CalendarDays,
  },
  editar_evento: {
    kind: 'ai.approvals.kinds.outside',
    detail: 'ai.approvals.details.editar_evento',
    consequence: 'ai.approvals.consequences.editar_evento',
    tone: 'positive',
    area: 'calendar',
    icon: CalendarDays,
  },
};

const FALLBACK: ApprovalToolInfo = {
  kind: 'ai.approvals.kinds.generic',
  detail: 'ai.approvals.details.generic',
  consequence: 'ai.approvals.consequences.generic',
  tone: 'danger',
  area: 'home',
  icon: ShieldAlert,
};

export function approvalToolInfo(tool: string): ApprovalToolInfo {
  return TOOLS[tool] ?? FALLBACK;
}

const READ_TYPES = {
  search: 'ai.activity.read.types.search',
  page: 'ai.activity.read.types.page',
  task: 'ai.activity.read.types.task',
  project: 'ai.activity.read.types.project',
  agenda: 'ai.activity.read.types.agenda',
  habit: 'ai.activity.read.types.habit',
  goal: 'ai.activity.read.types.goal',
  finance_transaction: 'ai.activity.read.types.finance_transaction',
  person: 'ai.activity.read.types.person',
  travel_trip: 'ai.activity.read.types.travel_trip',
  dream: 'ai.activity.read.types.dream',
  journal_day: 'ai.activity.read.types.journal_day',
  weekly_review: 'ai.activity.read.types.weekly_review',
  mcp_approval: 'ai.activity.read.types.mcp_approval',
} as const satisfies Record<string, MessageKey>;

export function readTypeKey(entityType: string | null): MessageKey {
  if (entityType !== null && Object.hasOwn(READ_TYPES, entityType)) {
    return READ_TYPES[entityType as keyof typeof READ_TYPES];
  }
  return 'ai.activity.read.types.unknown';
}

const ENTITY_LINKS = {
  page: { label: 'ai.activity.links.page', to: (id: string) => `/anotacoes/${id}` },
  task: { label: 'ai.activity.links.task', to: (id: string) => `/projetos/tarefas?tarefa=${id}` },
  event: { label: 'ai.activity.links.event', to: (id: string) => `/calendario?evento=${id}` },
  finance_transaction: {
    label: 'ai.activity.links.finance_transaction',
    to: (id: string) => `/financas/lancamentos?lancamento=${id}`,
  },
} as const satisfies Record<string, { label: MessageKey; to: (id: string) => string }>;

export interface EntityLink {
  readonly label: MessageKey;
  readonly to: string;
}

export function entityLink(entityType: string | null, entityId: string | null): EntityLink | null {
  if (entityType === null || entityId === null || !Object.hasOwn(ENTITY_LINKS, entityType)) {
    return null;
  }
  const link = ENTITY_LINKS[entityType as keyof typeof ENTITY_LINKS];
  return { label: link.label, to: link.to(encodeURIComponent(entityId)) };
}
