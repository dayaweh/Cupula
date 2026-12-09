import type { McpActivityItem, McpActivityKind, McpApproval } from '@cupula/contracts';
import { formatDate, formatDateLong, formatTime, zonedParts } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Card,
  EmptyState,
  Field,
  PageHeader,
  Select,
  useToast,
  type BadgeProps,
} from '@cupula/ui';
import { Bot, Eye, Pencil, ShieldAlert, ShieldCheck, Undo2, type LucideIcon } from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useAiActivity, useAiApprovals, useAiClients } from '../../api/ai-hooks.ts';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useUndoActivity } from '../../api/hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { entityLink, readTypeKey } from './ai-tools.ts';

const DAY_MS = 86_400_000;
const KINDS: readonly McpActivityKind[] = ['write', 'read', 'approval'];

const KIND_STYLE = {
  write: { icon: Pencil, seal: 'bg-success-soft text-success-ink', tone: 'success' },
  read: { icon: Eye, seal: 'bg-info-soft text-info-ink', tone: 'info' },
  approval: { icon: ShieldCheck, seal: 'bg-warning-soft text-warning-ink', tone: 'warning' },
} as const satisfies Record<
  McpActivityKind,
  { icon: LucideIcon; seal: string; tone: NonNullable<BadgeProps['tone']> }
>;

function dayKey(at: number): string {
  const parts = zonedParts(at);
  return `${String(parts.year)}-${String(parts.month).padStart(2, '0')}-${String(parts.day).padStart(2, '0')}`;
}

function dayIndex(at: number): number {
  const parts = zonedParts(at);
  return Math.round(Date.UTC(parts.year, parts.month - 1, parts.day) / DAY_MS);
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLocaleLowerCase('pt-BR') + text.slice(1);
}

interface DayGroup {
  readonly key: string;
  readonly at: number;
  readonly items: McpActivityItem[];
}

function groupByDay(items: readonly McpActivityItem[]): DayGroup[] {
  const groups: DayGroup[] = [];
  for (const item of items) {
    const key = dayKey(item.createdAt);
    const last = groups.at(-1);
    if (last?.key === key) {
      last.items.push(item);
    } else {
      groups.push({ key, at: item.createdAt, items: [item] });
    }
  }
  return groups;
}

function approvalState(approval: McpApproval | undefined, now: number) {
  if (approval === undefined) return null;
  if (approval.status === 'pending' && approval.expiresAt <= now) return 'expired';
  return approval.status;
}

function ActivityRow({
  item,
  approval,
  now,
}: {
  item: McpActivityItem;
  approval: McpApproval | undefined;
  now: number;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const undo = useUndoActivity();
  const refused = item.kind === 'read' && item.outcome !== 'ok';
  const style = refused
    ? { icon: ShieldAlert, seal: 'bg-danger-soft text-danger-ink', tone: 'danger' as const }
    : KIND_STYLE[item.kind];
  const Icon = style.icon;
  const link =
    item.kind === 'write' && item.linkable ? entityLink(item.entityType, item.entityId) : null;
  const state = item.kind === 'approval' ? approvalState(approval, now) : null;
  const label =
    item.title === null
      ? item.summary
      : t('ai.activity.titled', { summary: item.summary, title: item.title });

  let text: string;
  if (item.kind === 'write') {
    text = label;
  } else if (refused) {
    text = t(item.outcome === 'error' ? 'ai.activity.failed' : 'ai.activity.refused', {
      tool: item.tool,
    });
  } else if (item.kind === 'read') {
    text = t('ai.activity.read.verb', { what: t(readTypeKey(item.entityType)) });
  } else {
    text = t('ai.activity.requested', { summary: lowerFirst(item.summary) });
  }

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-card py-3.5">
      <span
        aria-hidden="true"
        className={`grid size-8 shrink-0 place-items-center rounded-full ${style.seal}`}
      >
        <Icon className="size-4" />
      </span>
      <div className="grid min-w-0 flex-1 basis-56 gap-1">
        <p className="flex flex-wrap items-center gap-2 text-base text-ink">
          <Badge tone={style.tone}>
            {refused
              ? t(
                  item.outcome === 'error'
                    ? 'ai.activity.kinds.failed'
                    : 'ai.activity.kinds.refused',
                )
              : t(`ai.activity.kinds.${item.kind}`)}
          </Badge>
          <span className="min-w-0 text-pretty break-words">{text}</span>
        </p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-ink-3">
          <Bot aria-hidden="true" className="size-3.5" />
          <span>{item.clientName}</span>
          {item.kind === 'read' && !refused ? (
            <>
              <span aria-hidden="true">·</span>
              <span>{t('ai.activity.noContent')}</span>
            </>
          ) : null}
        </p>
      </div>
      <div className="ml-auto flex shrink-0 flex-wrap items-center gap-3 max-sm:w-full max-sm:justify-between">
        {state === null ? null : (
          <Badge
            tone={state === 'executed' ? 'success' : state === 'failed' ? 'danger' : 'warning'}
          >
            {t(`ai.activity.states.${state}`)}
          </Badge>
        )}
        {link === null ? null : (
          <Link
            to={link.to}
            aria-label={t('ai.activity.linkOf', { label: t(link.label), summary: label })}
            className="text-sm font-medium text-action-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t(link.label)}
          </Link>
        )}
        {item.kind === 'approval' ? (
          <Link
            to="/ia/pedidos"
            aria-label={t('ai.activity.linkOf', {
              label: t('ai.activity.links.approval'),
              summary: item.summary,
            })}
            className="text-sm font-medium text-action-ink underline-offset-2 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
          >
            {t('ai.activity.links.approval')}
          </Link>
        ) : null}
        {item.undoable ? (
          <Button
            variant="ghost"
            size="sm"
            loading={undo.isPending}
            iconStart={<Undo2 aria-hidden="true" />}
            aria-label={t('ai.activity.undoOf', { summary: label })}
            onClick={() => {
              undo.mutate(item.id, {
                onSuccess: () => {
                  toast({
                    tone: 'success',
                    title: t('ai.activity.undoDone'),
                    description: label,
                  });
                },
                onError: (error) => {
                  if (isApiError(error) && error.code === 'conflict') {
                    toast({ tone: 'danger', title: t('ai.activity.undoConflict') });
                    return;
                  }
                  notifyError(error, t('ai.activity.undoFailed'));
                },
              });
            }}
          >
            {t('ai.activity.undo')}
          </Button>
        ) : null}
        <time
          dateTime={new Date(item.createdAt).toISOString()}
          className="text-sm text-ink-3 tabular-nums"
        >
          {formatTime(item.createdAt)}
        </time>
      </div>
    </li>
  );
}

function DaySection({
  group,
  now,
  approvals,
}: {
  group: DayGroup;
  now: number;
  approvals: ReadonlyMap<string, McpApproval>;
}) {
  const t = useT();
  const headingId = useId();
  const diff = dayIndex(now) - dayIndex(group.at);
  const title =
    diff === 0
      ? t('ai.activity.today')
      : diff === 1
        ? t('ai.activity.yesterday')
        : formatDateLong(group.at, { weekday: false });
  const sub = diff === 0 || diff === 1 ? formatDate(group.at) : '';
  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <h2 id={headingId} className="flex items-baseline gap-2 font-display text-lg text-ink">
        {title}
        {sub === '' ? null : <span className="font-sans text-sm text-ink-3">{sub}</span>}
      </h2>
      <Card padding="none">
        <ol className="divide-y divide-line">
          {group.items.map((item) => (
            <ActivityRow
              key={`${item.kind}-${item.id}`}
              item={item}
              approval={item.kind === 'approval' ? approvals.get(item.id) : undefined}
              now={now}
            />
          ))}
        </ol>
      </Card>
    </section>
  );
}

export function AiActivityPage() {
  const t = useT();
  useDocumentTitle(t('ai.activity.title'));
  const [clientId, setClientId] = useState('');
  const [kind, setKind] = useState<McpActivityKind | ''>('');
  const [now] = useState(() => Date.now());
  const filters = {
    ...(clientId === '' ? {} : { clientId }),
    ...(kind === '' ? {} : { kind }),
  };
  const activity = useAiActivity(filters);
  const clients = useAiClients();
  const approvals = useAiApprovals();
  const filtered = clientId !== '' || kind !== '';
  const items = activity.data?.pages.flatMap((page) => page.items) ?? [];
  const approvalMap = new Map((approvals.data?.items ?? []).map((item) => [item.id, item]));
  const clear = () => {
    setClientId('');
    setKind('');
  };

  let body;
  if (activity.isPending) {
    body = (
      <Card>
        <LoadingRows label={t('ai.activity.loading')} rows={5} />
      </Card>
    );
  } else if (activity.isError) {
    body = (
      <LoadError
        title={t('ai.activity.errorTitle')}
        error={activity.error}
        onRetry={() => {
          void activity.refetch();
        }}
      />
    );
  } else if (items.length === 0) {
    body = filtered ? (
      <EmptyState
        size="md"
        title={t('ai.activity.emptyFilteredTitle')}
        description={t('ai.activity.emptyFilteredDescription')}
        action={
          <Button variant="secondary" onClick={clear}>
            {t('ai.activity.filters.clear')}
          </Button>
        }
      />
    ) : (
      <EmptyState
        size="md"
        title={t('ai.activity.emptyTitle')}
        description={t('ai.activity.emptyDescription')}
        action={
          <Button asChild variant="secondary">
            <Link to="/configuracoes/ia">{t('ai.approvals.configure')}</Link>
          </Button>
        }
      />
    );
  } else {
    body = (
      <>
        <div className="grid gap-6">
          {groupByDay(items).map((group) => (
            <DaySection key={group.key} group={group} now={now} approvals={approvalMap} />
          ))}
        </div>
        {activity.hasNextPage ? (
          <Button
            variant="secondary"
            className="justify-self-center"
            loading={activity.isFetchingNextPage}
            onClick={() => {
              void activity.fetchNextPage();
            }}
          >
            {t('ai.activity.loadMore')}
          </Button>
        ) : null}
        <p className="text-sm text-ink-3">{t('ai.activity.footer')}</p>
      </>
    );
  }

  return (
    <>
      <PageHeader
        title={t('ai.activity.title')}
        description={t('ai.activity.description')}
        icon={<Bot aria-hidden="true" />}
        actions={
          <Button asChild variant="secondary">
            <Link to="/ia/pedidos">{t('ai.activity.approvals')}</Link>
          </Button>
        }
      />
      <div className="grid max-w-4xl gap-5">
        <div
          role="group"
          aria-label={t('ai.activity.filters.label')}
          className="flex flex-wrap items-end gap-x-4 gap-y-3"
        >
          <Field label={t('ai.activity.filters.client')} className="min-w-48 flex-1 basis-48">
            <Select
              value={clientId}
              onChange={(event) => {
                setClientId(event.target.value);
              }}
            >
              <option value="">{t('ai.activity.filters.allClients')}</option>
              {(clients.data?.items ?? []).map((client) => (
                <option key={client.id} value={client.id}>
                  {client.revokedAt === null
                    ? client.name
                    : t('ai.activity.filters.revoked', { name: client.name })}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('ai.activity.filters.kind')} className="min-w-40 flex-1 basis-40">
            <Select
              value={kind}
              onChange={(event) => {
                const next = event.target.value;
                setKind(KINDS.find((value) => value === next) ?? '');
              }}
            >
              <option value="">{t('ai.activity.filters.allKinds')}</option>
              {KINDS.map((value) => (
                <option key={value} value={value}>
                  {t(`ai.activity.kinds.${value}`)}
                </option>
              ))}
            </Select>
          </Field>
          <p aria-live="polite" className="pb-2 text-sm text-ink-2">
            {t(
              activity.hasNextPage ? 'ai.activity.filters.countMore' : 'ai.activity.filters.count',
              {
                count: items.length,
              },
            )}
          </p>
          <Button variant="ghost" size="sm" disabled={!filtered} className="mb-1" onClick={clear}>
            {t('ai.activity.filters.clear')}
          </Button>
        </div>
        {body}
      </div>
    </>
  );
}
