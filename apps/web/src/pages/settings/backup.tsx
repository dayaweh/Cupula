import {
  BACKUP_KEEP_MAX,
  BACKUP_KEEP_MIN,
  LIMITS,
  type Backup,
  type ExportResult,
  type Settings,
  type SettingsPatch,
} from '@cupula/contracts';
import { formatBytes, formatDateTime, formatNumber, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, EmptyState, Field, Input, Label, Switch, useToast } from '@cupula/ui';
import { DatabaseBackup, FileOutput, ShieldCheck, TriangleAlert } from 'lucide-react';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useBackups,
  useCreateBackup,
  useExportData,
  usePatchSettings,
  useVerifyBackup,
} from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ConfirmPasswordDialog } from './confirm-password.tsx';
import { SettingsCard } from './parts.tsx';

/* ---------- Agenda do backup automático ---------- */

function BackupSchedule({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const [enabled, setEnabled] = useState(settings.backup.enabled);
  const [time, setTime] = useState(settings.backup.time);
  const [keep, setKeep] = useState(String(settings.backup.keep));
  const [dir, setDir] = useState(settings.backup.dir ?? '');
  const [errors, setErrors] = useState<{ time?: string; keep?: string; dir?: string | undefined }>(
    {},
  );
  // Alteração que troca a pasta: espera a senha no diálogo. Não guarda a senha.
  const [pendingPatch, setPendingPatch] = useState<SettingsPatch | null>(null);
  const timeInput = useRef<HTMLInputElement>(null);
  const keepInput = useRef<HTMLInputElement>(null);
  const switchId = useId();

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const keepNumber = Number(keep);
    const found: { time?: string; keep?: string } = {};
    if (!/^\d{2}:\d{2}$/.test(time)) found.time = t('settings.backup.timeInvalid');
    if (
      !/^\d+$/.test(keep.trim()) ||
      keepNumber < BACKUP_KEEP_MIN ||
      keepNumber > BACKUP_KEEP_MAX
    ) {
      found.keep = t('settings.backup.keepInvalid', { min: BACKUP_KEEP_MIN, max: BACKUP_KEEP_MAX });
    }
    setErrors(found);
    if (found.time) timeInput.current?.focus();
    else if (found.keep) keepInput.current?.focus();
    if (found.time || found.keep) return;

    const folder = dir.trim();
    const next: SettingsPatch = {
      backup: { enabled, time, keep: keepNumber, dir: folder === '' ? null : folder },
    };
    // Trocar o destino dos backups pede a senha mestra (o servidor confere).
    if ((folder === '' ? null : folder) !== settings.backup.dir) {
      setPendingPatch(next);
      return;
    }
    patch.mutate(next, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('settings.saved') });
      },
      onError: failed,
    });
  };

  function failed(error: unknown) {
    if (isApiError(error) && error.code === 'validation_error') {
      setErrors({ dir: error.message });
      return;
    }
    notifyError(error, t('errors.saveFailed'));
  }

  return (
    <SettingsCard
      title={t('settings.backup.scheduleTitle')}
      description={t('settings.backup.description')}
    >
      <form noValidate className="grid gap-5" onSubmit={submit}>
        <div className="flex items-center gap-3">
          <Switch id={switchId} checked={enabled} onCheckedChange={setEnabled} />
          <Label htmlFor={switchId}>{t('settings.backup.enabled')}</Label>
        </div>
        <div className="grid gap-4 sm:grid-cols-[9rem_11rem] sm:items-start">
          <Field label={t('settings.backup.time')} error={errors.time}>
            <Input
              ref={timeInput}
              type="time"
              value={time}
              disabled={!enabled}
              onChange={(event) => {
                setTime(event.target.value);
              }}
            />
          </Field>
          <Field
            label={t('settings.backup.keep')}
            help={t('settings.backup.keepHelp')}
            error={errors.keep}
          >
            <Input
              ref={keepInput}
              type="number"
              inputMode="numeric"
              min={BACKUP_KEEP_MIN}
              max={BACKUP_KEEP_MAX}
              value={keep}
              disabled={!enabled}
              onChange={(event) => {
                setKeep(event.target.value);
              }}
            />
          </Field>
        </div>
        <Field
          label={t('settings.backup.dir')}
          hint={t('common.optional')}
          help={t('settings.backup.dirHelp')}
          error={errors.dir}
          className="max-w-xl"
        >
          <Input
            value={dir}
            maxLength={LIMITS.path}
            placeholder={t('settings.backup.dirPlaceholder')}
            autoComplete="off"
            spellCheck={false}
            onChange={(event) => {
              setDir(event.target.value);
              setErrors((current) => ({ ...current, dir: undefined }));
            }}
          />
        </Field>
        <Button type="submit" loading={patch.isPending} className="justify-self-start">
          {t('settings.backup.save')}
        </Button>
      </form>
      <ConfirmPasswordDialog
        open={pendingPatch !== null}
        onOpenChange={(open) => {
          if (!open) setPendingPatch(null);
        }}
        title={t('settings.backup.dirConfirmTitle')}
        description={t('settings.backup.dirConfirmDescription')}
        confirmLabel={t('settings.backup.dirConfirm')}
        onConfirm={async (password) => {
          if (pendingPatch === null) return;
          await patch.mutateAsync({ ...pendingPatch, password });
          toast({ tone: 'success', title: t('settings.saved') });
        }}
        onError={failed}
      />
    </SettingsCard>
  );
}

/* ---------- Lista de backups ---------- */

const KIND_LABELS = {
  auto: 'settings.backup.kinds.auto',
  manual: 'settings.backup.kinds.manual',
  pre_migration: 'settings.backup.kinds.preMigration',
} as const satisfies Record<Backup['kind'], MessageKey>;

function BackupRow({ backup }: { backup: Backup }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const verify = useVerifyBackup();
  const result = verify.data;
  const date = formatDateTime(backup.createdAt);
  const verifiedAt = result?.verifiedAt ?? backup.verifiedAt;

  return (
    <li className="grid gap-2 py-3.5">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="grid min-w-0 flex-1 basis-56 gap-1">
          <p className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-base text-ink">
            <span className="tabular-nums">{date}</span>
            <Badge tone="neutral" size="sm">
              {t(KIND_LABELS[backup.kind])}
            </Badge>
            {result ? (
              <Badge tone={result.ok ? 'success' : 'danger'} size="sm">
                {result.ok ? (
                  <ShieldCheck aria-hidden="true" />
                ) : (
                  <TriangleAlert aria-hidden="true" />
                )}
                {result.ok ? t('settings.backup.ok') : t('settings.backup.problems')}
              </Badge>
            ) : null}
          </p>
          <p className="text-sm text-ink-3">
            <span className="tabular-nums">{formatBytes(backup.size)}</span>
            <span aria-hidden="true"> · </span>
            {verifiedAt === null
              ? t('settings.backup.notVerified')
              : t('settings.backup.verifiedAt', { date: formatDateTime(verifiedAt) })}
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          loading={verify.isPending}
          aria-label={t('settings.backup.verifyOf', { date })}
          onClick={() => {
            verify.mutate(backup.id, {
              onSuccess: (outcome) => {
                toast(
                  outcome.ok
                    ? { tone: 'success', title: t('settings.backup.verifyOk') }
                    : { tone: 'danger', title: t('settings.backup.verifyBad') },
                );
              },
              onError: (error) => {
                notifyError(error, t('settings.backup.verifyFailed'));
              },
            });
          }}
        >
          {t('settings.backup.verify')}
        </Button>
      </div>
      {result && !result.ok && result.problems.length > 0 ? (
        <ul className="list-disc rounded-md bg-danger-soft py-2 pr-3 pl-7 text-sm text-danger-ink">
          {result.problems.map((problem) => (
            <li key={problem}>{problem}</li>
          ))}
        </ul>
      ) : null}
    </li>
  );
}

function BackupList() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const backups = useBackups();
  const create = useCreateBackup();
  const items = [...(backups.data?.items ?? [])].sort((a, b) => b.createdAt - a.createdAt);

  return (
    <SettingsCard
      title={t('settings.backup.listTitle')}
      action={
        <Button
          loading={create.isPending}
          iconStart={<DatabaseBackup aria-hidden="true" />}
          onClick={() => {
            create.mutate(undefined, {
              onSuccess: () => {
                toast({ tone: 'success', title: t('settings.backup.created') });
              },
              onError: (error) => {
                notifyError(error, t('settings.backup.createFailed'));
              },
            });
          }}
        >
          {t('settings.backup.runNow')}
        </Button>
      }
    >
      {backups.isPending ? (
        <LoadingRows label={t('settings.backup.listLoading')} />
      ) : backups.isError ? (
        <LoadError
          size="sm"
          title={t('errors.loadTitle')}
          error={backups.error}
          onRetry={() => {
            void backups.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('settings.backup.emptyTitle')}
          description={t('settings.backup.emptyDescription')}
        />
      ) : (
        <ul aria-label={t('settings.backup.listTitle')} className="-my-2 divide-y divide-line">
          {items.map((backup) => (
            <BackupRow key={backup.id} backup={backup} />
          ))}
        </ul>
      )}
      <div className="mt-6 rounded-lg border border-line bg-surface-2 p-4">
        <p className="text-md font-medium text-ink">{t('settings.backup.restoreTitle')}</p>
        <p className="mt-1 text-sm text-pretty text-ink-2">
          {t('settings.backup.restoreBefore')}{' '}
          <code className="rounded-sm border border-line bg-code px-1.5 py-0.5 font-mono text-xs text-ink">
            {t('settings.backup.restoreCommand')}
          </code>{' '}
          {t('settings.backup.restoreAfter')}
        </p>
      </div>
    </SettingsCard>
  );
}

export function BackupSection({ settings }: { settings: Settings }) {
  return (
    <>
      {/* A chave refaz o formulário quando as preferências salvas mudam. */}
      <BackupSchedule key={JSON.stringify(settings.backup)} settings={settings} />
      <BackupList />
    </>
  );
}

/* ---------- Exportar dados ---------- */

function ExportOutcome({ result }: { result: ExportResult }) {
  const t = useT();
  return (
    <div
      role="status"
      className="mt-5 grid gap-2 rounded-lg border border-success-mid bg-success-soft p-4 text-success-ink"
    >
      <p className="text-md font-semibold">{t('settings.export.resultTitle')}</p>
      <p className="text-sm">
        {t('settings.export.resultSummary', {
          tables: formatNumber(result.tables),
          rows: formatNumber(result.rows),
          files: formatNumber(result.files),
        })}
      </p>
      <div className="grid gap-1">
        <span className="text-xs font-medium">{t('settings.export.resultPath')}</span>
        <code className="rounded-md border border-line bg-surface px-3 py-2 font-mono text-xs break-all text-ink select-all">
          {result.path}
        </code>
      </div>
    </div>
  );
}

export function ExportSection() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const exporter = useExportData();
  const [confirming, setConfirming] = useState(false);

  return (
    <SettingsCard description={t('settings.export.description')}>
      <p className="max-w-[65ch] text-md text-pretty text-ink-2">{t('settings.export.note')}</p>
      <Button
        className="mt-5"
        variant="secondary"
        loading={exporter.isPending}
        iconStart={<FileOutput aria-hidden="true" />}
        onClick={() => {
          setConfirming(true);
        }}
      >
        {t('settings.export.action')}
      </Button>
      {/* A exportação sai em claro: o aviso e a senha mestra vêm juntos. */}
      <ConfirmPasswordDialog
        open={confirming}
        onOpenChange={setConfirming}
        title={t('settings.export.confirmTitle')}
        description={t('settings.export.confirmDescription')}
        help={t('settings.export.passwordHelp')}
        confirmLabel={t('settings.export.confirm')}
        onConfirm={async (password) => {
          await exporter.mutateAsync(password);
          toast({ tone: 'success', title: t('settings.export.done') });
        }}
        onError={(error) => {
          notifyError(error, t('settings.export.failed'));
        }}
      />
      {exporter.data ? <ExportOutcome result={exporter.data} /> : null}
    </SettingsCard>
  );
}
