import type {
  McpApproval,
  McpApprovalPreview,
  McpApprovalPreviewFieldKey,
} from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AreaSeal,
  Badge,
  Button,
  Card,
  EmptyState,
  PageHeader,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
  useToast,
} from '@cupula/ui';
import { ShieldCheck } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router';
import {
  APPROVALS_POLL_MS,
  useAiApprovals,
  useApproveAiApproval,
  useRejectAiApproval,
} from '../../api/ai-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { approvalToolInfo } from './ai-tools.ts';
import { ageLabel, expiresLabel } from './time.ts';

type Tab = 'waiting' | 'history';

function isWaiting(approval: McpApproval, now: number): boolean {
  return approval.status === 'pending' && approval.expiresAt > now;
}

function failureReason(approval: McpApproval): string | null {
  const result = approval.result;
  if (typeof result === 'object' && result !== null && 'reason' in result) {
    return typeof result.reason === 'string' ? result.reason : null;
  }
  return null;
}

const PREVIEW_LABELS: Record<McpApprovalPreviewFieldKey, MessageKey> = {
  titulo: 'ai.approvals.preview.fields.titulo',
  calendario: 'ai.approvals.preview.fields.calendario',
  ocorrencia: 'ai.approvals.preview.fields.ocorrencia',
  inicio: 'ai.approvals.preview.fields.inicio',
  fim: 'ai.approvals.preview.fields.fim',
  diaInteiro: 'ai.approvals.preview.fields.diaInteiro',
  fuso: 'ai.approvals.preview.fields.fuso',
  local: 'ai.approvals.preview.fields.local',
  descricao: 'ai.approvals.preview.fields.descricao',
  repeticao: 'ai.approvals.preview.fields.repeticao',
  lembretes: 'ai.approvals.preview.fields.lembretes',
};

function PreviewFields({ preview }: { preview: McpApprovalPreview }) {
  const t = useT();
  return (
    <div className="grid gap-2 px-card pb-card">
      <h3 className="text-sm font-semibold text-ink-2">{t('ai.approvals.preview.heading')}</h3>
      <dl className="grid gap-2">
        {preview.fields.map((field) => (
          <div key={field.key} className="grid gap-0.5 sm:grid-cols-[9rem_minmax(0,1fr)] sm:gap-3">
            <dt className="text-sm text-ink-3">{t(PREVIEW_LABELS[field.key])}</dt>
            <dd className="text-md break-words whitespace-pre-line text-ink">
              {field.value}
              {field.changed === true ? (
                <Badge tone="action" className="ml-2 align-middle">
                  {t('ai.approvals.preview.changed')}
                </Badge>
              ) : null}
            </dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function WaitingCard({
  approval,
  now,
  busy,
  onApprove,
  onReject,
}: {
  approval: McpApproval;
  now: number;
  busy: boolean;
  onApprove: () => void;
  onReject: () => void;
}) {
  const t = useT();
  const info = approvalToolInfo(approval.tool);
  const Icon = info.icon;
  return (
    <li>
      <Card padding="none" className="grid gap-0 overflow-hidden">
        <div className="grid gap-2 p-card">
          <div className="flex flex-wrap items-start gap-x-3 gap-y-2">
            <AreaSeal area={info.area} size="md" aria-hidden="true">
              <Icon />
            </AreaSeal>
            <h2 className="min-w-0 flex-1 basis-60 text-base font-semibold text-pretty text-ink">
              {approval.summary}
            </h2>
            <Badge tone="warning">{expiresLabel(approval.expiresAt, now, t)}</Badge>
          </div>
          <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm text-ink-2">
            <Badge tone={info.tone === 'danger' ? 'danger' : 'action'}>{t(info.kind)}</Badge>
            <span>{approval.clientName}</span>
            <span aria-hidden="true">·</span>
            <span>
              {t('ai.approvals.requested', { when: ageLabel(approval.createdAt, now, t) })}
            </span>
          </p>
        </div>
        {approval.preview === undefined ? null : <PreviewFields preview={approval.preview} />}
        <p className="border-y border-line bg-surface-2 px-card py-3 text-md text-pretty text-ink-2">
          {t(info.detail)}
        </p>
        <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-3 p-card">
          <p className="min-w-0 flex-1 basis-60 text-sm text-pretty text-ink-3">
            {t(info.consequence)}
          </p>
          <div className="flex flex-wrap gap-2">
            <Button
              variant="secondary"
              disabled={busy}
              aria-label={t('ai.approvals.rejectOf', { summary: approval.summary })}
              onClick={onReject}
            >
              {t('ai.approvals.reject')}
            </Button>
            <Button
              variant={info.tone === 'danger' ? 'danger' : 'primary'}
              disabled={busy}
              aria-label={t('ai.approvals.approveOf', { summary: approval.summary })}
              onClick={onApprove}
            >
              {t('ai.approvals.approve')}
            </Button>
          </div>
        </div>
      </Card>
    </li>
  );
}

function historyState(approval: McpApproval): 'executed' | 'rejected' | 'expired' | 'failed' {
  switch (approval.status) {
    case 'executed':
    case 'rejected':
    case 'failed':
      return approval.status;
    default:
      return 'expired';
  }
}

function HistoryRow({ approval, now }: { approval: McpApproval; now: number }) {
  const t = useT();
  const state = historyState(approval);
  const when = ageLabel(approval.decidedAt ?? approval.expiresAt, now, t);
  const params = { client: approval.clientName, when };
  const meta = {
    executed: t('ai.approvals.history.metaExecuted', params),
    rejected: t('ai.approvals.history.metaRejected', params),
    expired: t('ai.approvals.history.metaExpired', params),
    failed: t('ai.approvals.history.metaFailed', params),
  }[state];
  const label = {
    executed: t('ai.approvals.history.executed'),
    rejected: t('ai.approvals.history.rejected'),
    expired: t('ai.approvals.history.expired'),
    failed: t('ai.approvals.history.failed'),
  }[state];
  const tone = { executed: 'success', rejected: 'neutral', expired: 'neutral', failed: 'danger' }[
    state
  ] as 'success' | 'neutral' | 'danger';
  const info = approvalToolInfo(approval.tool);
  const Icon = info.icon;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-card py-3.5">
      <AreaSeal area={info.area} size="md" aria-hidden="true">
        <Icon />
      </AreaSeal>
      <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
        <p className="text-base text-ink">{approval.summary}</p>
        <p className="text-sm text-ink-3">{meta}</p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={tone}>{label}</Badge>
        {state === 'failed' ? (
          <span className="text-sm text-ink-2">
            {failureReason(approval) ?? t('ai.approvals.history.reasonFallback')}
          </span>
        ) : null}
      </div>
    </li>
  );
}

export function AiApprovalsPage() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  useDocumentTitle(t('ai.approvals.title'));
  const approvals = useAiApprovals(undefined, { poll: true });
  const approve = useApproveAiApproval();
  const reject = useRejectAiApproval();
  const [tab, setTab] = useState<Tab>('waiting');
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, APPROVALS_POLL_MS);
    return () => {
      window.clearInterval(timer);
    };
  }, []);
  const busy = approve.isPending || reject.isPending;

  const items = approvals.data?.items ?? [];
  const waiting = items
    .filter((item) => isWaiting(item, now))
    .sort((a, b) => b.createdAt - a.createdAt);
  const history = items
    .filter((item) => !isWaiting(item, now))
    .sort((a, b) => (b.decidedAt ?? b.createdAt) - (a.decidedAt ?? a.createdAt));

  const report = (decided: McpApproval) => {
    if (decided.status === 'executed') {
      toast({ tone: 'success', title: t('ai.approvals.executedToast') });
    } else if (decided.status === 'rejected') {
      toast({ tone: 'success', title: t('ai.approvals.rejectedToast') });
    } else if (decided.status === 'expired') {
      toast({ tone: 'info', title: t('ai.approvals.expiredToast') });
    } else {
      toast({
        tone: 'danger',
        title: t('ai.approvals.notExecutedToast'),
        description: failureReason(decided) ?? t('ai.approvals.history.reasonFallback'),
      });
    }
  };
  const onError = (error: unknown) => {
    notifyError(error, t('ai.approvals.failedTitle'));
  };

  let body;
  if (approvals.isPending) {
    body = (
      <Card>
        <LoadingRows label={t('ai.approvals.loading')} rows={3} />
      </Card>
    );
  } else if (approvals.isError) {
    body = (
      <LoadError
        title={t('ai.approvals.errorTitle')}
        error={approvals.error}
        onRetry={() => {
          void approvals.refetch();
        }}
      />
    );
  } else {
    body = (
      <Tabs
        value={tab}
        onValueChange={(next) => {
          if (next === 'waiting' || next === 'history') setTab(next);
        }}
      >
        <TabsList aria-label={t('ai.approvals.tabsLabel')}>
          <TabsTrigger value="waiting">
            {t('ai.approvals.tabWaiting', { count: waiting.length })}
          </TabsTrigger>
          <TabsTrigger value="history">
            {t('ai.approvals.tabHistory', { count: history.length })}
          </TabsTrigger>
        </TabsList>
        <TabsContent value="waiting" className="grid gap-4">
          <p className="text-sm text-pretty text-ink-3">{t('ai.approvals.waitingNote')}</p>
          {waiting.length === 0 ? (
            <EmptyState
              size="md"
              title={t('ai.approvals.empty.title')}
              description={t('ai.approvals.empty.description')}
            />
          ) : (
            <ul aria-label={t('ai.approvals.listLabel')} className="grid gap-4">
              {waiting.map((approval) => (
                <WaitingCard
                  key={approval.id}
                  approval={approval}
                  now={now}
                  busy={busy}
                  onApprove={() => {
                    if (busy) return;
                    approve.mutate(approval.id, { onSuccess: report, onError });
                  }}
                  onReject={() => {
                    if (busy) return;
                    reject.mutate(approval.id, { onSuccess: report, onError });
                  }}
                />
              ))}
            </ul>
          )}
        </TabsContent>
        <TabsContent value="history" className="grid gap-4">
          <p className="text-sm text-pretty text-ink-3">{t('ai.approvals.history.note')}</p>
          {history.length === 0 ? (
            <EmptyState
              size="md"
              title={t('ai.approvals.history.emptyTitle')}
              description={t('ai.approvals.history.emptyDescription')}
            />
          ) : (
            <Card padding="none">
              <ul aria-label={t('ai.approvals.historyListLabel')} className="divide-y divide-line">
                {history.map((approval) => (
                  <HistoryRow key={approval.id} approval={approval} now={now} />
                ))}
              </ul>
            </Card>
          )}
          <p className="text-sm text-ink-3">{t('ai.approvals.history.footer')}</p>
        </TabsContent>
      </Tabs>
    );
  }

  return (
    <>
      <PageHeader
        title={t('ai.approvals.title')}
        description={t('ai.approvals.description')}
        icon={<ShieldCheck aria-hidden="true" />}
        actions={
          <Button asChild variant="secondary">
            <Link to="/configuracoes/ia">{t('ai.approvals.configure')}</Link>
          </Button>
        }
      />
      <div className="grid max-w-3xl gap-5">{body}</div>
    </>
  );
}
