import { DENSITIES, THEMES, type Settings } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Field, Label, RadioGroup, RadioGroupItem, Select, useToast } from '@cupula/ui';
import { useId, useRef, useState, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { describeError, useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import {
  MIN_PASSWORD_LENGTH,
  PasswordInput,
  formatCountdown,
} from '../../session/auth-screens.tsx';
import { useSession } from '../../session/session.tsx';
import { useAppearance } from '../../shell/appearance.ts';
import { SettingsCard } from './parts.tsx';

/* ---------- Aparência ---------- */

const THEME_LABELS = {
  light: 'theme.light',
  dark: 'theme.dark',
  system: 'theme.system',
} as const satisfies Record<Settings['theme'], MessageKey>;

const DENSITY_LABELS = {
  comfortable: 'density.comfortable',
  compact: 'density.compact',
} as const satisfies Record<Settings['density'], MessageKey>;

interface ChoiceGroupProps<T extends string> {
  title: string;
  help: string;
  options: readonly T[];
  value: T;
  label: (option: T) => string;
  onChange: (option: T) => void;
}

function ChoiceGroup<T extends string>({
  title,
  help,
  options,
  value,
  label,
  onChange,
}: ChoiceGroupProps<T>) {
  const id = useId();
  return (
    <div className="grid gap-3">
      <div className="grid gap-0.5">
        <p id={`${id}-title`} className="text-md font-medium text-ink">
          {title}
        </p>
        <p id={`${id}-help`} className="text-sm text-ink-3">
          {help}
        </p>
      </div>
      <RadioGroup
        aria-labelledby={`${id}-title`}
        aria-describedby={`${id}-help`}
        value={value}
        onValueChange={(next) => {
          const option = options.find((item) => item === next);
          if (option !== undefined) onChange(option);
        }}
        className="gap-x-6 gap-y-2.5 sm:grid-flow-col sm:justify-start"
      >
        {options.map((option) => (
          <div key={option} className="flex items-center gap-2.5">
            <RadioGroupItem id={`${id}-${option}`} value={option} />
            <Label htmlFor={`${id}-${option}`} className="font-normal">
              {label(option)}
            </Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}

export function AppearanceSection() {
  const t = useT();
  const { theme, density, changeTheme, changeDensity } = useAppearance();
  return (
    <SettingsCard description={t('settings.appearance.description')}>
      <div className="grid gap-7">
        <ChoiceGroup
          title={t('theme.label')}
          help={t('settings.appearance.themeHelp')}
          options={THEMES}
          value={theme}
          label={(option) => t(THEME_LABELS[option])}
          onChange={changeTheme}
        />
        <ChoiceGroup
          title={t('density.label')}
          help={t('settings.appearance.densityHelp')}
          options={DENSITIES}
          value={density}
          label={(option) => t(DENSITY_LABELS[option])}
          onChange={changeDensity}
        />
      </div>
    </SettingsCard>
  );
}

/* ---------- Segurança ---------- */

const AUTO_LOCK_CHOICES = [1, 5, 10, 15, 30, 60, 120] as const;

function AutoLockCard({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const current = settings.autoLockMinutes;
  // Um valor fora da lista (definido por outro meio) continua aparecendo como opção.
  const choices = [...new Set<number>([...AUTO_LOCK_CHOICES, current])].sort((a, b) => a - b);
  const describe = (minutes: number) =>
    minutes % 60 === 0
      ? t('settings.security.hours', { count: minutes / 60 })
      : t('settings.security.minutes', { count: minutes });

  return (
    <SettingsCard title={t('settings.security.autoLockTitle')}>
      <Field
        label={t('settings.security.autoLock')}
        help={t('settings.security.autoLockHelp')}
        className="max-w-xs"
      >
        <Select
          value={String(current)}
          disabled={patch.isPending}
          onChange={(event) => {
            const minutes = Number(event.target.value);
            if (!Number.isInteger(minutes) || minutes === current) return;
            patch.mutate(
              { autoLockMinutes: minutes },
              {
                onSuccess: () => {
                  toast({ tone: 'success', title: t('settings.saved') });
                },
                onError: (error) => {
                  notifyError(error, t('errors.saveFailed'));
                },
              },
            );
          }}
        >
          {choices.map((minutes) => (
            <option key={minutes} value={minutes}>
              {describe(minutes)}
            </option>
          ))}
        </Select>
      </Field>
    </SettingsCard>
  );
}

interface PasswordErrors {
  current?: string | undefined;
  next?: string | undefined;
  confirm?: string | undefined;
}

function ChangePasswordCard() {
  const t = useT();
  const { toast } = useToast();
  const { changePassword } = useSession();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [errors, setErrors] = useState<PasswordErrors>({});
  const [pending, setPending] = useState(false);
  const currentInput = useRef<HTMLInputElement>(null);
  const nextInput = useRef<HTMLInputElement>(null);
  const confirmInput = useRef<HTMLInputElement>(null);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (pending) return;
    const found: PasswordErrors = {};
    if (current.length === 0) found.current = t('settings.security.errors.currentRequired');
    if (Array.from(next).length < MIN_PASSWORD_LENGTH) {
      found.next = t('auth.setup.errors.tooShort', { min: MIN_PASSWORD_LENGTH });
    } else if (next === current) {
      found.next = t('settings.security.errors.same');
    } else if (confirm !== next) {
      found.confirm = t('auth.setup.errors.mismatch');
    }
    setErrors(found);
    if (found.current) currentInput.current?.focus();
    else if (found.next) nextInput.current?.focus();
    else if (found.confirm) confirmInput.current?.focus();
    if (found.current || found.next || found.confirm) return;

    // As senhas saem dos campos assim que são enviadas.
    const input = { currentPassword: current, newPassword: next };
    setCurrent('');
    setNext('');
    setConfirm('');
    setVisible(false);
    setPending(true);
    try {
      await changePassword(input);
      toast({
        tone: 'success',
        title: t('settings.security.changed'),
        description: t('settings.security.changedDescription'),
      });
    } catch (failure) {
      if (isApiError(failure) && failure.status === 401) {
        setErrors({ current: t('settings.security.errors.currentInvalid') });
      } else if (isApiError(failure) && failure.status === 429) {
        setErrors({
          current: t('settings.security.errors.rateLimited', {
            time: formatCountdown(failure.retryAfterMs ?? 30_000),
          }),
        });
      } else if (isApiError(failure) && failure.code === 'validation_error') {
        setErrors({ next: failure.message });
      } else if (!isApiError(failure) || failure.status !== 423) {
        toast({
          tone: 'danger',
          title: t('settings.security.errors.failed'),
          description: describeError(failure, t),
        });
      }
      currentInput.current?.focus();
    } finally {
      setPending(false);
    }
  };

  return (
    <SettingsCard
      title={t('settings.security.passwordTitle')}
      description={t('settings.security.passwordNote')}
    >
      <form
        noValidate
        className="grid max-w-sm gap-4"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <Field label={t('settings.security.current')} error={errors.current} required>
          <PasswordInput
            ref={currentInput}
            size="md"
            name="current-password"
            autoComplete="current-password"
            value={current}
            visible={visible}
            onVisibleChange={setVisible}
            onChange={(event) => {
              setCurrent(event.target.value);
            }}
          />
        </Field>
        <Field
          label={t('settings.security.next')}
          help={t('auth.setup.passwordHelp', { min: MIN_PASSWORD_LENGTH })}
          error={errors.next}
          required
        >
          <PasswordInput
            ref={nextInput}
            size="md"
            name="new-password"
            autoComplete="new-password"
            value={next}
            visible={visible}
            onVisibleChange={setVisible}
            onChange={(event) => {
              setNext(event.target.value);
            }}
          />
        </Field>
        <Field label={t('settings.security.confirm')} error={errors.confirm} required>
          <PasswordInput
            ref={confirmInput}
            size="md"
            name="confirm-password"
            autoComplete="new-password"
            value={confirm}
            visible={visible}
            onVisibleChange={setVisible}
            onChange={(event) => {
              setConfirm(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" loading={pending} className="justify-self-start">
          {t('settings.security.submit')}
        </Button>
      </form>
    </SettingsCard>
  );
}

export function SecuritySection({ settings }: { settings: Settings }) {
  return (
    <>
      <AutoLockCard settings={settings} />
      <ChangePasswordCard />
    </>
  );
}
