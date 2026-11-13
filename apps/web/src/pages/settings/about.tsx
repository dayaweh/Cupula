import type { Job } from '@cupula/contracts';
import { formatDateTime, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, EmptyState } from '@cupula/ui';
import {
  BrainCircuit,
  HardDrive,
  Plug,
  Radio,
  Server,
  ShieldCheck,
  type LucideIcon,
} from 'lucide-react';
import { useJobs } from '../../api/hooks.ts';
import { useSession } from '../../session/session.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { SettingsCard } from './parts.tsx';

/* ---------- Privacidade e conexões (somente leitura) ---------- */

const CONNECTIONS: readonly { icon: LucideIcon; label: MessageKey; value: MessageKey }[] = [
  { icon: Server, label: 'settings.privacy.server', value: 'settings.privacy.serverValue' },
  { icon: BrainCircuit, label: 'settings.privacy.ai', value: 'settings.privacy.aiValue' },
  {
    icon: Plug,
    label: 'settings.privacy.integrations',
    value: 'settings.privacy.integrationsValue',
  },
  { icon: Radio, label: 'settings.privacy.telemetry', value: 'settings.privacy.telemetryValue' },
  { icon: HardDrive, label: 'settings.privacy.storage', value: 'settings.privacy.storageValue' },
];

export function PrivacySection() {
  const t = useT();
  return (
    <SettingsCard description={t('settings.privacy.description')}>
      <div className="flex gap-3 rounded-lg border border-success-mid bg-success-soft p-4 text-success-ink">
        <ShieldCheck aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
        <div className="grid gap-0.5">
          <p className="text-md font-semibold">{t('settings.privacy.headline')}</p>
          <p className="text-sm text-pretty">{t('settings.privacy.headlineText')}</p>
        </div>
      </div>
      <dl aria-label={t('settings.privacy.listLabel')} className="mt-4 divide-y divide-line">
        {CONNECTIONS.map(({ icon: Icon, label, value }) => (
          <div key={label} className="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
            <dt className="flex min-w-0 flex-1 basis-48 items-center gap-3 text-md font-medium text-ink">
              <Icon aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
              {t(label)}
            </dt>
            <dd className="text-md text-ink-2 max-sm:pl-7">{t(value)}</dd>
          </div>
        ))}
      </dl>
    </SettingsCard>
  );
}

/* ---------- Sistema ---------- */

const JOB_KIND_LABELS: Readonly<Record<string, MessageKey>> = {
  'backup.daily': 'settings.system.kinds.backupDaily',
  'reminders.fire': 'settings.system.kinds.remindersFire',
  'sessions.cleanup': 'settings.system.kinds.sessionsCleanup',
};

const JOB_STATUS_LABELS = {
  pending: 'settings.system.statuses.pending',
  running: 'settings.system.statuses.running',
  done: 'settings.system.statuses.done',
  failed: 'settings.system.statuses.failed',
} as const satisfies Record<Job['status'], MessageKey>;

const JOB_STATUS_TONES = {
  pending: 'neutral',
  running: 'info',
  done: 'success',
  failed: 'danger',
} as const satisfies Record<Job['status'], string>;

function JobRow({ job }: { job: Job }) {
  const t = useT();
  const kindKey = JOB_KIND_LABELS[job.kind];
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-1.5 py-3">
      <div className="grid min-w-0 flex-1 basis-56 gap-0.5">
        <p className="text-base text-ink">{kindKey ? t(kindKey) : job.kind}</p>
        <p className="text-sm text-ink-3 tabular-nums">
          {t('settings.system.nextRun', { date: formatDateTime(job.runAt) })}
        </p>
        <p className={job.lastError ? 'text-sm text-danger-ink' : 'text-sm text-ink-3'}>
          {job.lastError
            ? t('settings.system.lastError', { error: job.lastError })
            : t('settings.system.noError')}
        </p>
      </div>
      <Badge tone={JOB_STATUS_TONES[job.status]}>{t(JOB_STATUS_LABELS[job.status])}</Badge>
    </li>
  );
}

export function SystemSection() {
  const t = useT();
  const { version } = useSession();
  const jobs = useJobs();
  const items = [...(jobs.data?.items ?? [])].sort((a, b) => a.runAt - b.runAt);

  return (
    <>
      <SettingsCard description={t('settings.system.description')}>
        <dl className="flex items-baseline gap-3">
          <dt className="text-md font-medium text-ink">{t('settings.system.version')}</dt>
          <dd className="font-mono text-sm text-ink-2">{version}</dd>
        </dl>
      </SettingsCard>
      <SettingsCard title={t('settings.system.jobsTitle')}>
        {jobs.isPending ? (
          <LoadingRows label={t('settings.system.jobsLoading')} />
        ) : jobs.isError ? (
          <LoadError
            size="sm"
            title={t('errors.loadTitle')}
            error={jobs.error}
            onRetry={() => {
              void jobs.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <EmptyState
            size="sm"
            title={t('settings.system.jobsEmptyTitle')}
            description={t('settings.system.jobsEmptyDescription')}
          />
        ) : (
          <ul aria-label={t('settings.system.jobsTitle')} className="-my-2 divide-y divide-line">
            {items.map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </ul>
        )}
      </SettingsCard>
    </>
  );
}
