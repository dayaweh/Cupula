import { MCP_LIMITS, type AiModules, type Settings, type SettingsPatch } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { AreaSeal, Badge, Switch, useToast, type AreaId } from '@cupula/ui';
import {
  BookHeart,
  CalendarDays,
  FolderKanban,
  History,
  Lock,
  NotebookPen,
  Plane,
  ShieldCheck,
  Sparkles,
  Target,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import { useId, useState } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { AiClientsCard } from './ai-clients.tsx';
import { ConfirmPasswordDialog } from './confirm-password.tsx';
import { SettingsCard } from './parts.tsx';

type ModuleId = keyof AiModules;

interface ModuleDefinition {
  readonly id: ModuleId;
  readonly area: AreaId;
  readonly icon: LucideIcon;
  readonly writes: boolean;
  readonly sensitive: boolean;
  readonly name: MessageKey;
  readonly description: MessageKey;
}

const MODULES: readonly ModuleDefinition[] = [
  {
    id: 'notes',
    area: 'notes',
    icon: NotebookPen,
    writes: true,
    sensitive: false,
    name: 'ai.settings.modules.items.notes.name',
    description: 'ai.settings.modules.items.notes.description',
  },
  {
    id: 'projects',
    area: 'projects',
    icon: FolderKanban,
    writes: true,
    sensitive: false,
    name: 'ai.settings.modules.items.projects.name',
    description: 'ai.settings.modules.items.projects.description',
  },
  {
    id: 'agenda',
    area: 'calendar',
    icon: CalendarDays,
    writes: true,
    sensitive: false,
    name: 'ai.settings.modules.items.agenda.name',
    description: 'ai.settings.modules.items.agenda.description',
  },
  {
    id: 'goals',
    area: 'goals',
    icon: Target,
    writes: true,
    sensitive: false,
    name: 'ai.settings.modules.items.goals.name',
    description: 'ai.settings.modules.items.goals.description',
  },
  {
    id: 'travel',
    area: 'travel',
    icon: Plane,
    writes: false,
    sensitive: false,
    name: 'ai.settings.modules.items.travel.name',
    description: 'ai.settings.modules.items.travel.description',
  },
  {
    id: 'dreams',
    area: 'dreams',
    icon: Sparkles,
    writes: false,
    sensitive: false,
    name: 'ai.settings.modules.items.dreams.name',
    description: 'ai.settings.modules.items.dreams.description',
  },
  {
    id: 'finance',
    area: 'finance',
    icon: Wallet,
    writes: true,
    sensitive: true,
    name: 'ai.settings.modules.items.finance.name',
    description: 'ai.settings.modules.items.finance.description',
  },
  {
    id: 'people',
    area: 'people',
    icon: UsersRound,
    writes: false,
    sensitive: true,
    name: 'ai.settings.modules.items.people.name',
    description: 'ai.settings.modules.items.people.description',
  },
  {
    id: 'journal',
    area: 'notes',
    icon: BookHeart,
    writes: true,
    sensitive: true,
    name: 'ai.settings.modules.items.journal.name',
    description: 'ai.settings.modules.items.journal.description',
  },
];

interface PasswordChange {
  readonly title: string;
  readonly description: string;
  readonly confirmLabel: string;
  readonly patch: SettingsPatch;
}

const linkClass =
  'inline-flex min-h-9 items-center gap-2 rounded-md border border-line-strong bg-surface px-3 text-md font-medium text-ink shadow-relief ' +
  'transition-[background-color,border-color] duration-(--dur-1) ease-soft hover:border-control hover:bg-surface-2 ' +
  'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus [&_svg]:size-4 [&_svg]:text-ink-3';

function AiShortcuts() {
  const t = useT();
  return (
    <nav aria-label={t('ai.settings.shortcuts')}>
      <ul className="flex flex-wrap gap-2">
        <li>
          <Link to="/ia/pedidos" className={linkClass}>
            <ShieldCheck aria-hidden="true" />
            {t('ai.settings.links.approvals')}
          </Link>
        </li>
        <li>
          <Link to="/ia/atividade" className={linkClass}>
            <History aria-hidden="true" />
            {t('ai.settings.links.activity')}
          </Link>
        </li>
      </ul>
    </nav>
  );
}

function GeneralCard({
  enabled,
  busy,
  onToggle,
}: {
  enabled: boolean;
  busy: boolean;
  onToggle: (next: boolean) => void;
}) {
  const t = useT();
  const nameId = useId();
  return (
    <SettingsCard
      title={t('ai.settings.general.title')}
      description={t('ai.settings.general.description')}
    >
      <div className="grid gap-4">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
          <div className="grid min-w-0 flex-1 basis-60 gap-0.5">
            <p id={nameId} className="text-md font-medium text-ink">
              {t('ai.settings.general.label')}
            </p>
            <p className="text-sm text-ink-2">{t('ai.settings.general.hint')}</p>
          </div>
          <Badge tone={enabled ? 'success' : 'neutral'} aria-live="polite">
            {enabled ? t('ai.settings.general.on') : t('ai.settings.general.off')}
          </Badge>
          <Switch
            checked={enabled}
            disabled={busy}
            aria-labelledby={nameId}
            onCheckedChange={(next) => {
              if (next !== enabled) onToggle(next);
            }}
          />
        </div>
        <ul
          aria-label={t('ai.settings.general.sealsLabel')}
          className="flex flex-wrap gap-2 text-sm text-ink-2"
        >
          {(
            [
              'ai.settings.general.sealVault',
              'ai.settings.general.sealLocal',
              'ai.settings.general.sealLog',
            ] as const
          ).map((key) => (
            <li key={key}>
              <Badge tone="outline">{t(key)}</Badge>
            </li>
          ))}
        </ul>
        <p className="text-sm text-pretty text-ink-3">{t('ai.settings.general.notice')}</p>
      </div>
    </SettingsCard>
  );
}

function ModuleRow({
  module,
  checked,
  disabled,
  onToggle,
}: {
  module: ModuleDefinition;
  checked: boolean;
  disabled: boolean;
  onToggle: (next: boolean) => void;
}) {
  const t = useT();
  const nameId = useId();
  const descriptionId = useId();
  const Icon = module.icon;
  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
      <AreaSeal area={module.area} size="md" aria-hidden="true">
        <Icon />
      </AreaSeal>
      <div className="grid min-w-0 flex-1 basis-56 gap-1">
        <p id={nameId} className="text-md font-medium text-ink">
          {t(module.name)}
        </p>
        <p id={descriptionId} className="text-sm text-pretty text-ink-2">
          {t(module.description)}
        </p>
        <div className="flex flex-wrap gap-1.5">
          <Badge tone={module.writes ? 'action' : 'neutral'}>
            {module.writes
              ? t('ai.settings.modules.scopeWrite')
              : t('ai.settings.modules.scopeRead')}
          </Badge>
          {module.sensitive ? (
            <Badge tone="warning">
              <Lock aria-hidden="true" />
              {t('ai.settings.modules.asksPassword')}
            </Badge>
          ) : null}
        </div>
      </div>
      <Switch
        checked={checked}
        disabled={disabled}
        aria-labelledby={nameId}
        aria-describedby={descriptionId}
        onCheckedChange={(next) => {
          if (next !== checked) onToggle(next);
        }}
      />
    </li>
  );
}

function ModulesCard({
  settings,
  busy,
  onToggle,
}: {
  settings: Settings;
  busy: boolean;
  onToggle: (module: ModuleDefinition, next: boolean) => void;
}) {
  const t = useT();
  const enabled = settings.ai.enabled;
  const on = MODULES.filter((module) => settings.ai.modules[module.id]).length;
  const sensitive = MODULES.filter((module) => module.sensitive).length;
  return (
    <SettingsCard
      title={t('ai.settings.modules.title')}
      description={t('ai.settings.modules.description')}
    >
      {enabled ? null : (
        <p className="mb-2 text-sm font-medium text-ink-2">{t('ai.settings.modules.offNote')}</p>
      )}
      <ul aria-label={t('ai.settings.modules.listLabel')} className="divide-y divide-line">
        {MODULES.map((module) => (
          <ModuleRow
            key={module.id}
            module={module}
            checked={settings.ai.modules[module.id]}
            disabled={!enabled || busy}
            onToggle={(next) => {
              onToggle(module, next);
            }}
          />
        ))}
      </ul>
      <p className="mt-3 flex flex-wrap gap-x-2 text-sm text-ink-3">
        <span>{t('ai.settings.modules.count', { on, total: MODULES.length })}</span>
        <span aria-hidden="true">·</span>
        <span>{t('ai.settings.modules.passwordCount', { count: sensitive })}</span>
      </p>
    </SettingsCard>
  );
}

export function AiSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const [pending, setPending] = useState<PasswordChange | null>(null);

  const apply = (change: SettingsPatch) => {
    patch.mutate(change, {
      onSuccess: () => {
        toast({ tone: 'success', title: t('ai.settings.saved') });
      },
      onError: (error) => {
        notifyError(error, t('errors.saveFailed'));
      },
    });
  };

  return (
    <>
      <p className="max-w-[60ch] text-md text-pretty text-ink-2">{t('ai.settings.description')}</p>
      <AiShortcuts />
      <GeneralCard
        enabled={settings.ai.enabled}
        busy={patch.isPending}
        onToggle={(next) => {
          if (!next) {
            apply({ ai: { enabled: false } });
            return;
          }
          setPending({
            title: t('ai.settings.general.confirmTitle'),
            description: t('ai.settings.general.confirmDescription'),
            confirmLabel: t('ai.settings.general.confirmLabel'),
            patch: { ai: { enabled: true } },
          });
        }}
      />
      <ModulesCard
        settings={settings}
        busy={patch.isPending}
        onToggle={(module, next) => {
          const change: SettingsPatch = { ai: { modules: { [module.id]: next } } };
          if (!next || !module.sensitive) {
            apply(change);
            return;
          }
          const name = t(module.name);
          setPending({
            title: t('ai.settings.modules.confirmTitle', { name }),
            description: t('ai.settings.modules.confirmDescription', { name }),
            confirmLabel: t('ai.settings.modules.confirmLabel'),
            patch: change,
          });
        }}
      />
      <AiClientsCard limit={MCP_LIMITS.maxClients} />
      <ConfirmPasswordDialog
        open={pending !== null}
        onOpenChange={(open) => {
          if (!open) setPending(null);
        }}
        title={pending?.title ?? ''}
        description={pending?.description ?? ''}
        confirmLabel={pending?.confirmLabel ?? ''}
        onConfirm={async (password) => {
          if (pending === null) return;
          await patch.mutateAsync({ ...pending.patch, password });
          toast({ tone: 'success', title: t('ai.settings.saved') });
        }}
        onError={(error) => {
          notifyError(error, t('errors.saveFailed'));
        }}
      />
    </>
  );
}
