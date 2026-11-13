import { useT } from '@cupula/i18n/react';
import {
  AreaAtmosphere,
  Button,
  Checkbox,
  ErrorState,
  Field,
  IconButton,
  Input,
  Label,
  Progress,
  Spinner,
  cn,
} from '@cupula/ui';
import { Eye, EyeOff, LogOut, ShieldAlert } from 'lucide-react';
import {
  useEffect,
  useId,
  useRef,
  useState,
  type ComponentProps,
  type ReactNode,
  type SyntheticEvent,
} from 'react';
import { isApiError } from '../api/client.ts';
import { BrandMark } from '../shell/brand-mark.tsx';
import { useDocumentTitle } from '../shell/document-title.ts';
import { useSession } from './session.tsx';

/** Mínimo da senha mestra (o servidor confere de novo). */
export const MIN_PASSWORD_LENGTH = 10;
const GREAT_PASSWORD_LENGTH = 16;

/* ---------- Moldura das telas de fora da casca ---------- */

interface AuthFrameProps {
  children: ReactNode;
  /** Dentro de um diálogo (tela de bloqueio) o conteúdo não é o `<main>` da página. */
  as?: 'main' | 'div';
}

/** Uma coluna calma, centrada, com a marca em cima: a porta de entrada da Cúpula. */
export function AuthFrame({ children, as: Wrapper = 'main' }: AuthFrameProps) {
  const t = useT();
  return (
    <div
      data-area="home"
      className="relative isolate flex min-h-dvh flex-col items-center justify-center px-4 py-10"
    >
      <AreaAtmosphere area="home" />
      <Wrapper className="flex w-full max-w-md animate-rise-in flex-col gap-8">
        <p className="flex items-center justify-center gap-2.5 font-display text-2xl font-medium text-ink">
          <BrandMark className="size-7 text-action" />
          {t('app.name')}
        </p>
        <div className="rounded-xl border border-line-strong bg-surface p-6 shadow-raised sm:p-8">
          {children}
        </div>
        <p className="text-center text-sm text-pretty text-ink-3">{t('auth.footer')}</p>
      </Wrapper>
    </div>
  );
}

function AuthHeading({ title, intro }: { title: string; intro: string }) {
  return (
    <div className="mb-6 grid gap-2">
      <h1 className="font-display text-3xl leading-snug font-normal text-balance text-ink">
        {title}
      </h1>
      <p className="text-base text-pretty text-ink-2">{intro}</p>
    </div>
  );
}

/* ---------- Carregando e servidor fora do ar ---------- */

/** Aparece só se a consulta demorar: a entrada atrasada evita o pisca-pisca. */
export function LoadingScreen() {
  const t = useT();
  return (
    <div
      role="status"
      aria-label={t('auth.loading')}
      className="grid min-h-dvh animate-fade-in place-items-center [animation-delay:240ms]"
    >
      <div className="flex flex-col items-center gap-5">
        <BrandMark className="size-12 text-action" />
        <Spinner tone="muted" />
      </div>
    </div>
  );
}

export function UnreachableScreen() {
  const t = useT();
  const { retry } = useSession();
  useDocumentTitle(t('auth.statusErrorTitle'));
  return (
    <AuthFrame>
      <ErrorState
        size="sm"
        className="max-w-none py-2"
        title={t('auth.statusErrorTitle')}
        description={t('auth.statusErrorDescription')}
        action={<Button onClick={retry}>{t('common.retry')}</Button>}
      />
    </AuthFrame>
  );
}

/* ---------- Campo de senha ---------- */

interface PasswordInputProps extends Omit<ComponentProps<typeof Input>, 'type'> {
  visible: boolean;
  onVisibleChange: (visible: boolean) => void;
}

/** Campo de senha com mostrar/ocultar. Usa as props de acessibilidade do <Field> em volta. */
export function PasswordInput({
  visible,
  onVisibleChange,
  size = 'lg',
  className,
  ...props
}: PasswordInputProps) {
  const t = useT();
  return (
    <div className="relative">
      <Input
        size={size}
        type={visible ? 'text' : 'password'}
        autoCapitalize="none"
        autoCorrect="off"
        spellCheck={false}
        className={cn('pr-12', className)}
        {...props}
      />
      <IconButton
        label={visible ? t('auth.hidePassword') : t('auth.showPassword')}
        aria-pressed={visible}
        size="sm"
        className="absolute top-1/2 right-1.5 -translate-y-1/2"
        onClick={() => {
          onVisibleChange(!visible);
        }}
      >
        {visible ? <EyeOff aria-hidden="true" /> : <Eye aria-hidden="true" />}
      </IconButton>
    </div>
  );
}

/* ---------- Contagem regressiva do 429 ---------- */

interface Countdown {
  /** Milissegundos que faltam; zero quando não há espera. */
  remainingMs: number;
  start: (ms: number) => void;
}

export function useCountdown(): Countdown {
  const [clock, setClock] = useState<{ until: number; now: number } | null>(null);
  const until = clock?.until ?? null;

  useEffect(() => {
    if (until === null) return;
    const timer = window.setInterval(() => {
      const now = Date.now();
      setClock((current) => (current && now < current.until ? { ...current, now } : null));
    }, 250);
    return () => {
      window.clearInterval(timer);
    };
  }, [until]);

  return {
    remainingMs: clock ? Math.max(0, clock.until - clock.now) : 0,
    start: (ms) => {
      const now = Date.now();
      setClock(ms > 0 ? { until: now + ms, now } : null);
    },
  };
}

/** `1:05` */
export function formatCountdown(ms: number): string {
  const seconds = Math.ceil(ms / 1000);
  return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
}

/* ---------- Entrar e Desbloquear ---------- */

interface PasswordFormProps {
  submitLabel: string;
  onSubmit: (password: string) => Promise<void>;
  /** Ação secundária ao lado do botão (ex.: "Sair" na tela de bloqueio). */
  secondary?: ReactNode;
}

/** Um campo de senha, erro genérico e espera com contagem quando o servidor pede (429). */
function PasswordForm({ submitLabel, onSubmit, secondary }: PasswordFormProps) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | undefined>(undefined);
  const [pending, setPending] = useState(false);
  const countdown = useCountdown();
  const input = useRef<HTMLInputElement>(null);
  const waiting = countdown.remainingMs > 0;

  useEffect(() => {
    input.current?.focus();
  }, []);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (pending || waiting) return;
    if (password.length === 0) {
      setError(t('auth.errors.required'));
      input.current?.focus();
      return;
    }
    // A senha sai do campo assim que é enviada: não fica na tela nem no estado.
    const secret = password;
    setPassword('');
    setVisible(false);
    setError(undefined);
    setPending(true);
    try {
      await onSubmit(secret);
    } catch (failure) {
      if (isApiError(failure) && failure.status === 429) {
        countdown.start(failure.retryAfterMs ?? 30_000);
        setError(t('auth.errors.rateLimited'));
      } else if (isApiError(failure) && failure.status === 401) {
        setError(t('auth.errors.invalid'));
      } else if (isApiError(failure) && failure.code === 'network_error') {
        setError(t('auth.errors.network'));
      } else {
        setError(t('auth.errors.generic'));
      }
      setPending(false);
      input.current?.focus();
    }
  };

  return (
    <form
      noValidate
      className="grid gap-5"
      onSubmit={(event) => {
        void submit(event);
      }}
    >
      <Field label={t('auth.password')} error={error}>
        <PasswordInput
          ref={input}
          name="password"
          autoComplete="current-password"
          value={password}
          visible={visible}
          onVisibleChange={setVisible}
          onChange={(event) => {
            setPassword(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-col gap-2">
        <Button type="submit" size="lg" loading={pending} disabled={waiting}>
          {waiting ? t('auth.wait', { time: formatCountdown(countdown.remainingMs) }) : submitLabel}
        </Button>
        {secondary}
      </div>
    </form>
  );
}

export function LoginScreen() {
  const t = useT();
  const { login } = useSession();
  useDocumentTitle(t('auth.login.pageTitle'));
  return (
    <AuthFrame>
      <AuthHeading title={t('auth.login.title')} intro={t('auth.login.intro')} />
      <PasswordForm submitLabel={t('auth.login.submit')} onSubmit={login} />
    </AuthFrame>
  );
}

/** Conteúdo da tela de bloqueio; quem a põe por cima do app é o portão de sessão. */
export function UnlockScreen() {
  const t = useT();
  const { unlock, logout } = useSession();
  const [leaving, setLeaving] = useState(false);
  const [leaveFailed, setLeaveFailed] = useState(false);

  const signOut = async () => {
    setLeaving(true);
    setLeaveFailed(false);
    try {
      await logout();
    } catch {
      setLeaveFailed(true);
      setLeaving(false);
    }
  };

  return (
    <AuthFrame as="div">
      <AuthHeading title={t('auth.unlock.title')} intro={t('auth.unlock.intro')} />
      <PasswordForm
        submitLabel={t('auth.unlock.submit')}
        onSubmit={unlock}
        secondary={
          <Button
            variant="ghost"
            size="lg"
            loading={leaving}
            iconStart={<LogOut aria-hidden="true" />}
            onClick={() => {
              void signOut();
            }}
          >
            {t('nav.signOut')}
          </Button>
        }
      />
      {leaveFailed ? (
        <p role="alert" className="mt-3 text-center text-sm font-medium text-danger-ink">
          {t('auth.signOutFailed')}
        </p>
      ) : null}
    </AuthFrame>
  );
}

/* ---------- Primeiro acesso: criar a senha mestra ---------- */

interface SetupErrors {
  password?: string | undefined;
  confirm?: string | undefined;
  acknowledge?: string | undefined;
}

export function SetupScreen() {
  const t = useT();
  const { setup } = useSession();
  useDocumentTitle(t('auth.setup.pageTitle'));
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [visible, setVisible] = useState(false);
  const [acknowledged, setAcknowledged] = useState(false);
  const [errors, setErrors] = useState<SetupErrors>({});
  const [pending, setPending] = useState(false);
  const passwordInput = useRef<HTMLInputElement>(null);
  const confirmInput = useRef<HTMLInputElement>(null);
  const checkbox = useRef<HTMLButtonElement>(null);
  const checkboxId = useId();
  const checkboxErrorId = `${checkboxId}-error`;

  useEffect(() => {
    passwordInput.current?.focus();
  }, []);

  // Comprimento em caracteres de verdade (um emoji conta um), como a pessoa enxerga.
  const length = Array.from(password).length;
  const missing = MIN_PASSWORD_LENGTH - length;
  // Vazio, o texto de ajuda do campo já diz o mínimo: o medidor fica calado.
  const meterText =
    length === 0
      ? null
      : missing > 0
        ? t('auth.setup.meterShort', { count: missing })
        : length >= GREAT_PASSWORD_LENGTH
          ? t('auth.setup.meterGreat')
          : t('auth.setup.meterGood');

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (pending) return;
    const found: SetupErrors = {};
    if (length < MIN_PASSWORD_LENGTH) {
      found.password = t('auth.setup.errors.tooShort', { min: MIN_PASSWORD_LENGTH });
    } else if (confirm !== password) {
      found.confirm = t('auth.setup.errors.mismatch');
    }
    if (!acknowledged) found.acknowledge = t('auth.setup.errors.acknowledge');
    setErrors(found);
    if (found.password) passwordInput.current?.focus();
    else if (found.confirm) confirmInput.current?.focus();
    else if (found.acknowledge) checkbox.current?.focus();
    if (found.password || found.confirm || found.acknowledge) return;

    const secret = password;
    setPassword('');
    setConfirm('');
    setVisible(false);
    setPending(true);
    try {
      await setup(secret);
    } catch (failure) {
      const message =
        isApiError(failure) && failure.code === 'network_error'
          ? t('auth.errors.network')
          : isApiError(failure) && failure.code === 'validation_error'
            ? failure.message
            : t('auth.errors.generic');
      setErrors({ password: message });
      setPending(false);
      passwordInput.current?.focus();
    }
  };

  return (
    <AuthFrame>
      <AuthHeading title={t('auth.setup.title')} intro={t('auth.setup.intro')} />
      <form
        noValidate
        className="grid gap-5"
        onSubmit={(event) => {
          void submit(event);
        }}
      >
        <div className="flex gap-3 rounded-lg border border-warning-mid bg-warning-soft p-4 text-warning-ink">
          <ShieldAlert aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
          <div className="grid gap-1">
            <p className="text-md font-semibold">{t('auth.setup.warningTitle')}</p>
            <p className="text-sm text-pretty">{t('auth.setup.warning')}</p>
          </div>
        </div>

        <Field
          label={t('auth.password')}
          help={t('auth.setup.passwordHelp', { min: MIN_PASSWORD_LENGTH })}
          error={errors.password}
          required
        >
          <PasswordInput
            ref={passwordInput}
            name="new-password"
            autoComplete="new-password"
            value={password}
            visible={visible}
            onVisibleChange={setVisible}
            onChange={(event) => {
              setPassword(event.target.value);
            }}
          />
          <div className="grid gap-1.5">
            <Progress
              size="sm"
              label={t('auth.setup.meterLabel')}
              value={Math.min(length, GREAT_PASSWORD_LENGTH)}
              max={GREAT_PASSWORD_LENGTH}
              tone={missing > 0 ? 'warning' : 'success'}
            />
            {meterText ? <p className="text-sm text-ink-2">{meterText}</p> : null}
          </div>
        </Field>

        <Field label={t('auth.setup.confirm')} error={errors.confirm} required>
          <PasswordInput
            ref={confirmInput}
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

        <div className="grid gap-1.5">
          <div className="flex items-start gap-3">
            <Checkbox
              ref={checkbox}
              id={checkboxId}
              checked={acknowledged}
              aria-required="true"
              aria-invalid={errors.acknowledge ? true : undefined}
              aria-describedby={errors.acknowledge ? checkboxErrorId : undefined}
              className="mt-0.5"
              onCheckedChange={(checked) => {
                setAcknowledged(checked === true);
              }}
            />
            <Label htmlFor={checkboxId} className="font-normal text-pretty text-ink">
              {t('auth.setup.acknowledge')}
            </Label>
          </div>
          {errors.acknowledge ? (
            <p
              id={checkboxErrorId}
              role="alert"
              className="pl-8 text-sm font-medium text-danger-ink"
            >
              {errors.acknowledge}
            </p>
          ) : null}
        </div>

        <Button type="submit" size="lg" loading={pending}>
          {t('auth.setup.submit')}
        </Button>
      </form>
    </AuthFrame>
  );
}
