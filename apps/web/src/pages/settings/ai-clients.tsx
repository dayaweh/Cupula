import type { McpClient } from '@cupula/contracts';
import { formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  EmptyState,
  useToast,
} from '@cupula/ui';
import { Bot, Plus } from 'lucide-react';
import { useState } from 'react';
import { useAiClients, usePatchAiClient, useRevokeAiClient } from '../../api/ai-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { ageLabel } from '../ai/time.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AiConnectDialog } from './ai-connect-dialog.tsx';
import { ConfirmPasswordDialog } from './confirm-password.tsx';
import { SettingsCard } from './parts.tsx';

function ClientRow({
  client,
  now,
  busy,
  onRevoke,
  onAllowWrite,
  onMakeReadOnly,
}: {
  client: McpClient;
  now: number;
  busy: boolean;
  onRevoke: () => void;
  onAllowWrite: () => void;
  onMakeReadOnly: () => void;
}) {
  const t = useT();
  const writes = client.scope === 'write';
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-md bg-surface-3 text-ink-2"
      >
        <Bot className="size-5" />
      </span>
      <div className="grid min-w-0 flex-1 basis-56 gap-1">
        <p className="flex flex-wrap items-center gap-2 text-md font-medium text-ink">
          <span className="min-w-0 break-words">{client.name}</span>
          <Badge tone={writes ? 'action' : 'neutral'}>
            {writes ? t('ai.settings.modules.scopeWrite') : t('ai.settings.modules.scopeRead')}
          </Badge>
        </p>
        <p className="text-sm text-ink-2">
          {t('ai.settings.clients.created', { date: formatDate(client.createdAt) })}
          <span aria-hidden="true"> · </span>
          {client.lastUsedAt === null
            ? t('ai.settings.clients.neverUsed')
            : t('ai.settings.clients.lastUsed', { when: ageLabel(client.lastUsedAt, now, t) })}
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        {writes ? (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-label={t('ai.settings.clients.makeReadOnlyOf', { name: client.name })}
            onClick={onMakeReadOnly}
          >
            {t('ai.settings.clients.makeReadOnly')}
          </Button>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            disabled={busy}
            aria-label={t('ai.settings.clients.allowWriteOf', { name: client.name })}
            onClick={onAllowWrite}
          >
            {t('ai.settings.clients.allowWrite')}
          </Button>
        )}
        <Button
          variant="danger"
          size="sm"
          disabled={busy}
          aria-label={t('ai.settings.clients.revokeOf', { name: client.name })}
          onClick={onRevoke}
        >
          {t('ai.settings.clients.revoke')}
        </Button>
      </div>
    </li>
  );
}

export function AiClientsCard({ limit }: { limit: number }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const clients = useAiClients();
  const patch = usePatchAiClient();
  const revoke = useRevokeAiClient();
  const [connectOpen, setConnectOpen] = useState(false);
  const [revoking, setRevoking] = useState<McpClient | null>(null);
  const [allowing, setAllowing] = useState<McpClient | null>(null);
  const [now] = useState(() => Date.now());

  const active = (clients.data?.items ?? []).filter((client) => client.revokedAt === null);
  const full = active.length >= limit;
  const connectButton = (
    <Button
      iconStart={<Plus aria-hidden="true" />}
      disabled={full}
      onClick={() => {
        setConnectOpen(true);
      }}
    >
      {t('ai.settings.clients.connect')}
    </Button>
  );

  let body;
  if (clients.isPending) {
    body = <LoadingRows label={t('ai.settings.clients.loading')} rows={2} />;
  } else if (clients.isError) {
    body = (
      <LoadError
        size="sm"
        title={t('ai.settings.clients.errorTitle')}
        error={clients.error}
        onRetry={() => {
          void clients.refetch();
        }}
      />
    );
  } else if (active.length === 0) {
    body = (
      <EmptyState
        size="sm"
        title={t('ai.settings.clients.empty.title')}
        description={t('ai.settings.clients.empty.description')}
        action={connectButton}
      />
    );
  } else {
    body = (
      <>
        <ul aria-label={t('ai.settings.clients.listLabel')} className="divide-y divide-line">
          {active.map((client) => (
            <ClientRow
              key={client.id}
              client={client}
              now={now}
              busy={patch.isPending || revoke.isPending}
              onRevoke={() => {
                setRevoking(client);
              }}
              onAllowWrite={() => {
                setAllowing(client);
              }}
              onMakeReadOnly={() => {
                patch.mutate(
                  { id: client.id, input: { scope: 'read' } },
                  {
                    onSuccess: () => {
                      toast({ tone: 'success', title: t('ai.settings.clients.scopeChanged') });
                    },
                    onError: (error) => {
                      notifyError(error, t('ai.settings.clients.scopeFailed'));
                    },
                  },
                );
              }}
            />
          ))}
        </ul>
        <p className="mt-3 flex flex-wrap gap-x-2 text-sm text-ink-3">
          <span>{t('ai.settings.clients.count', { count: active.length, limit })}</span>
          <span aria-hidden="true">·</span>
          <span>{t('ai.settings.clients.tokenNote')}</span>
        </p>
        {full ? (
          <p className="mt-2 text-sm font-medium text-ink-2">
            {t('ai.settings.clients.limitReached')}
          </p>
        ) : null}
      </>
    );
  }

  return (
    <SettingsCard
      title={t('ai.settings.clients.title')}
      description={t('ai.settings.clients.description')}
      action={active.length === 0 && !clients.isError ? undefined : connectButton}
    >
      {body}
      <AiConnectDialog open={connectOpen} onOpenChange={setConnectOpen} />
      <AlertDialog
        open={revoking !== null}
        onOpenChange={(open) => {
          if (!open) setRevoking(null);
        }}
      >
        <AlertDialogContent>
          <div className="grid gap-1.5">
            <AlertDialogTitle>
              {t('ai.settings.clients.revokeTitle', { name: revoking?.name ?? '' })}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t('ai.settings.clients.revokeDescription')}
            </AlertDialogDescription>
          </div>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                onClick={() => {
                  if (revoking === null) return;
                  revoke.mutate(revoking.id, {
                    onSuccess: () => {
                      toast({ tone: 'success', title: t('ai.settings.clients.revoked') });
                    },
                    onError: (error) => {
                      notifyError(error, t('ai.settings.clients.revokeFailed'));
                    },
                  });
                }}
              >
                {t('ai.settings.clients.revoke')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
      <ConfirmPasswordDialog
        open={allowing !== null}
        onOpenChange={(open) => {
          if (!open) setAllowing(null);
        }}
        title={t('ai.settings.clients.writeTitle')}
        description={t('ai.settings.clients.writeDescription', { name: allowing?.name ?? '' })}
        confirmLabel={t('ai.settings.clients.writeConfirm')}
        onConfirm={async (password) => {
          if (allowing === null) return;
          await patch.mutateAsync({ id: allowing.id, input: { scope: 'write', password } });
          toast({ tone: 'success', title: t('ai.settings.clients.scopeChanged') });
        }}
        onError={(error) => {
          notifyError(error, t('ai.settings.clients.scopeFailed'));
        }}
      />
    </SettingsCard>
  );
}
