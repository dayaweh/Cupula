import type { McpClientScope, McpConnection } from '@cupula/contracts';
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
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Label,
  RadioGroup,
  RadioGroupItem,
  useToast,
} from '@cupula/ui';
import { Copy } from 'lucide-react';
import { useEffect, useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { useAiConnection, useCreateAiClient } from '../../api/ai-hooks.ts';
import { isApiError } from '../../api/client.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { PasswordInput, formatCountdown } from '../../session/auth-screens.tsx';
import { LoadError, LoadingRows } from '../query-state.tsx';

type Step = 'name' | 'password' | 'token' | 'recipes';

const STEPS: readonly Step[] = ['name', 'password', 'token', 'recipes'];
function mcpUrl(port: number): string {
  return `http://127.0.0.1:${port}/mcp`;
}

export function claudeCodeCommand(port: number, token: string): string {
  return `claude mcp add --transport http cupula ${mcpUrl(port)} --header "Authorization: Bearer ${token}"`;
}

export function claudeDesktopConfig(connection: McpConnection, token: string): string {
  return JSON.stringify(
    {
      mcpServers: {
        cupula: {
          command: 'node',
          args: [connection.bridgePath],
          env: { CUPULA_MCP_TOKEN: token, CUPULA_MCP_URL: mcpUrl(connection.port) },
        },
      },
    },
    null,
    2,
  );
}

function CodeBlock({ id, label, children }: { id: string; label: string; children: string }) {
  return (
    <pre
      id={id}
      aria-label={label}
      tabIndex={0}
      className="rounded-md border border-line bg-code px-3 py-2 font-mono text-xs break-all whitespace-pre-wrap text-ink"
    >
      <code>{children}</code>
    </pre>
  );
}

function useCopy() {
  const { toast } = useToast();
  return (value: string, successTitle: string, failureTitle: string) => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(value);
        toast({ tone: 'success', title: successTitle });
      } catch {
        toast({ tone: 'danger', title: failureTitle });
      }
    })();
  };
}

function NameStep({
  name,
  scope,
  error,
  onName,
  onScope,
  onNext,
}: {
  name: string;
  scope: McpClientScope;
  error: string | undefined;
  onName: (value: string) => void;
  onScope: (value: McpClientScope) => void;
  onNext: () => void;
}) {
  const t = useT();
  const baseId = useId();
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        if (name.trim() === '') {
          input.current?.focus();
        }
        onNext();
      }}
    >
      <StepHeading
        title={t('ai.settings.connect.name.title')}
        description={t('ai.settings.connect.name.description')}
      />
      <Field label={t('ai.settings.connect.name.label')} error={error} required>
        <Input
          ref={input}
          autoFocus
          value={name}
          maxLength={60}
          autoComplete="off"
          onChange={(event) => {
            onName(event.target.value);
          }}
        />
      </Field>
      <div className="grid gap-2">
        <p className="text-md font-medium text-ink">{t('ai.settings.connect.name.scopeLabel')}</p>
        <RadioGroup
          aria-label={t('ai.settings.connect.name.scopeLabel')}
          value={scope}
          onValueChange={(next) => {
            if (next === 'read' || next === 'write') onScope(next);
          }}
        >
          {(['read', 'write'] as const).map((value) => {
            const id = `${baseId}-${value}`;
            return (
              <div key={value} className="flex items-center gap-3">
                <RadioGroupItem id={id} value={value} />
                <Label htmlFor={id} className="font-medium text-ink">
                  {value === 'read'
                    ? t('ai.settings.connect.name.scopeRead')
                    : t('ai.settings.connect.name.scopeWrite')}
                </Label>
              </div>
            );
          })}
        </RadioGroup>
        <p className="text-sm text-ink-3">{t('ai.settings.connect.name.scopeHint')}</p>
      </div>
      <DialogFooter>
        <Button type="submit">{t('ai.settings.connect.next')}</Button>
      </DialogFooter>
    </form>
  );
}

function StepHeading({ title, description }: { title: string; description: string }) {
  return (
    <div className="grid gap-1">
      <h3 className="font-display text-lg leading-snug font-medium text-ink">{title}</h3>
      <p className="text-md text-pretty text-ink-2">{description}</p>
    </div>
  );
}

function PasswordStep({
  error,
  pending,
  onBack,
  onSubmit,
}: {
  error: string | undefined;
  pending: boolean;
  onBack: () => void;
  onSubmit: (password: string) => void;
}) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [localError, setLocalError] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);
  return (
    <form
      noValidate
      className="grid gap-4"
      onSubmit={(event: SyntheticEvent) => {
        event.preventDefault();
        if (pending) return;
        if (password === '') {
          setLocalError(t('settings.reauth.required'));
          input.current?.focus();
          return;
        }
        const typed = password;
        setPassword('');
        setVisible(false);
        setLocalError(undefined);
        onSubmit(typed);
      }}
    >
      <StepHeading
        title={t('ai.settings.connect.password.title')}
        description={t('ai.settings.connect.password.description')}
      />
      <Field label={t('ai.settings.connect.password.label')} error={localError ?? error} required>
        <PasswordInput
          ref={input}
          size="md"
          name="current-password"
          autoComplete="current-password"
          autoFocus
          value={password}
          visible={visible}
          onVisibleChange={setVisible}
          onChange={(event) => {
            setPassword(event.target.value);
            setLocalError(undefined);
          }}
        />
      </Field>
      <DialogFooter>
        <Button variant="secondary" disabled={pending} onClick={onBack}>
          {t('ai.settings.connect.back')}
        </Button>
        <Button type="submit" loading={pending}>
          {t('ai.settings.connect.create')}
        </Button>
      </DialogFooter>
    </form>
  );
}

function TokenStep({ token, onNext }: { token: string; onNext: () => void }) {
  const t = useT();
  const copy = useCopy();
  return (
    <div className="grid gap-4">
      <StepHeading
        title={t('ai.settings.connect.token.title')}
        description={t('ai.settings.connect.token.description')}
      />
      <div className="flex flex-wrap items-center gap-2">
        <code
          aria-label={t('ai.settings.connect.token.label')}
          className="min-w-0 flex-1 basis-60 rounded-md border border-line bg-code px-3 py-2 font-mono text-xs break-all text-ink select-all"
        >
          {token}
        </code>
        <Button
          variant="secondary"
          autoFocus
          data-step-focus=""
          iconStart={<Copy aria-hidden="true" />}
          onClick={() => {
            copy(
              token,
              t('ai.settings.connect.token.copied'),
              t('ai.settings.connect.token.copyFailed'),
            );
          }}
        >
          {t('ai.settings.connect.token.copy')}
        </Button>
      </div>
      <p
        role="note"
        className="rounded-md bg-warning-soft px-3 py-2 text-sm text-pretty text-warning-ink"
      >
        {t('ai.settings.connect.token.warning')}
      </p>
      <DialogFooter>
        <Button onClick={onNext}>{t('ai.settings.connect.next')}</Button>
      </DialogFooter>
    </div>
  );
}

function Recipe({
  name,
  kind,
  code,
  codeLabel,
  codeId,
  warning,
  help,
  copyLabel,
  copied,
  failed,
  note,
  primary = false,
}: {
  name: string;
  kind: string;
  code: string;
  codeLabel: string;
  codeId: string;
  warning?: string;
  help: string;
  copyLabel: string;
  copied: string;
  failed: string;
  note?: ReactNode;
  primary?: boolean;
}) {
  const copy = useCopy();
  return (
    <article
      aria-label={name}
      className="grid gap-2 rounded-lg border border-line bg-surface-2 p-3"
    >
      <div className="flex items-center justify-between gap-2">
        <strong className="text-md font-semibold text-ink">{name}</strong>
        <Badge tone="neutral">{kind}</Badge>
      </div>
      <CodeBlock id={codeId} label={codeLabel}>
        {code}
      </CodeBlock>
      {warning ? <p className="text-sm text-pretty text-warning-ink">{warning}</p> : null}
      {note}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <Button
          variant="secondary"
          size="sm"
          autoFocus={primary}
          data-step-focus={primary ? '' : undefined}
          iconStart={<Copy aria-hidden="true" />}
          onClick={() => {
            copy(code, copied, failed);
          }}
        >
          {copyLabel}
        </Button>
        <span className="text-sm text-ink-3">{help}</span>
      </div>
    </article>
  );
}

function RecipesStep({
  token,
  scope,
  onDone,
}: {
  token: string;
  scope: McpClientScope;
  onDone: () => void;
}) {
  const t = useT();
  const baseId = useId();
  const connection = useAiConnection();
  const scopeLabel =
    scope === 'write' ? t('ai.settings.modules.scopeWrite') : t('ai.settings.modules.scopeRead');
  return (
    <div className="grid gap-4">
      <StepHeading
        title={t('ai.settings.connect.recipes.title')}
        description={t('ai.settings.connect.recipes.description')}
      />
      {connection.data === undefined ? (
        connection.isError ? (
          <LoadError
            size="sm"
            title={t('ai.settings.connect.recipes.loadError')}
            error={connection.error}
            onRetry={() => void connection.refetch()}
          />
        ) : (
          <LoadingRows label={t('ai.settings.connect.recipes.loading')} rows={2} />
        )
      ) : (
        <>
          <Recipe
            name={t('ai.settings.connect.recipes.claudeCode.name')}
            kind={t('ai.settings.connect.recipes.claudeCode.kind')}
            code={claudeCodeCommand(connection.data.port, token)}
            codeLabel={t('ai.settings.connect.recipes.claudeCode.name')}
            codeId={`${baseId}-code`}
            warning={t('ai.settings.connect.recipes.claudeCode.warning')}
            help={t('ai.settings.connect.recipes.claudeCode.help')}
            copyLabel={t('ai.settings.connect.recipes.claudeCode.copy')}
            copied={t('ai.settings.connect.recipes.claudeCode.copied')}
            failed={t('ai.settings.connect.recipes.copyFailed')}
            primary
          />
          <Recipe
            name={t('ai.settings.connect.recipes.claudeDesktop.name')}
            kind={t('ai.settings.connect.recipes.claudeDesktop.kind')}
            code={claudeDesktopConfig(connection.data, token)}
            codeLabel={t('ai.settings.connect.recipes.claudeDesktop.name')}
            codeId={`${baseId}-desktop`}
            help={t('ai.settings.connect.recipes.claudeDesktop.help')}
            copyLabel={t('ai.settings.connect.recipes.claudeDesktop.copy')}
            copied={t('ai.settings.connect.recipes.claudeDesktop.copied')}
            failed={t('ai.settings.connect.recipes.copyFailed')}
            note={
              <p className="text-sm text-pretty text-ink-2">
                {t('ai.settings.connect.recipes.claudeDesktop.fileNoteBefore')}{' '}
                <code className="rounded-sm border border-line bg-code px-1.5 py-0.5 font-mono text-xs text-ink">
                  CUPULA_MCP_TOKEN_FILE
                </code>{' '}
                {t('ai.settings.connect.recipes.claudeDesktop.fileNoteAfter')}
              </p>
            }
          />
        </>
      )}
      <DialogFooter className="items-center sm:justify-between">
        <p className="text-sm text-ink-3">
          {t('ai.settings.connect.footer', { scope: scopeLabel })}
        </p>
        <Button onClick={onDone}>{t('ai.settings.connect.done')}</Button>
      </DialogFooter>
    </div>
  );
}

function ConnectBody({
  close,
  setBusy,
  onTokenOnScreen,
}: {
  close: () => void;
  setBusy: (busy: boolean) => void;
  onTokenOnScreen: (visible: boolean) => void;
}) {
  const t = useT();
  const notifyError = useErrorToast();
  const create = useCreateAiClient();
  const { reset } = create;
  const [step, setStep] = useState<Step>('name');
  const [name, setName] = useState('');
  const [scope, setScope] = useState<McpClientScope>('read');
  const [nameError, setNameError] = useState<string | undefined>();
  const [passwordError, setPasswordError] = useState<string | undefined>();
  const [token, setToken] = useState<string | null>(null);

  useEffect(() => reset, [reset]);

  useEffect(() => {
    onTokenOnScreen(token !== null);
    return () => {
      onTokenOnScreen(false);
    };
  }, [token, onTokenOnScreen]);

  const submitPassword = (password: string) => {
    setPasswordError(undefined);
    setBusy(true);
    create.mutate(
      { name: name.trim(), scope, password },
      {
        onSuccess: (created) => {
          setBusy(false);
          setToken(created.token);
          setStep('token');
        },
        onError: (failure) => {
          setBusy(false);
          if (isApiError(failure) && failure.status === 401) {
            setPasswordError(t('settings.reauth.invalid'));
          } else if (isApiError(failure) && failure.status === 429) {
            setPasswordError(
              t('settings.reauth.rateLimited', {
                time: formatCountdown(failure.retryAfterMs ?? 30_000),
              }),
            );
          } else {
            notifyError(failure, t('ai.settings.connect.password.failed'));
          }
        },
      },
    );
  };

  const stepNumber = STEPS.indexOf(step) + 1;

  return (
    <div className="grid gap-4">
      <DialogHeader>
        <DialogTitle>{t('ai.settings.connect.title')}</DialogTitle>
        <DialogDescription>{t('ai.settings.connect.description')}</DialogDescription>
      </DialogHeader>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p aria-live="polite" className="text-sm font-medium text-ink-3">
          {t('ai.settings.connect.step', { step: stepNumber, total: STEPS.length })}
        </p>
        {token === null ? null : <Badge tone="warning">{t('ai.settings.connect.once')}</Badge>}
      </div>
      {step === 'name' ? (
        <NameStep
          name={name}
          scope={scope}
          error={nameError}
          onName={(value) => {
            setName(value);
            setNameError(undefined);
          }}
          onScope={setScope}
          onNext={() => {
            if (name.trim() === '') {
              setNameError(t('ai.settings.connect.name.required'));
              return;
            }
            setStep('password');
          }}
        />
      ) : null}
      {step === 'password' ? (
        <PasswordStep
          error={passwordError}
          pending={create.isPending}
          onBack={() => {
            setPasswordError(undefined);
            setStep('name');
          }}
          onSubmit={submitPassword}
        />
      ) : null}
      {step === 'token' && token !== null ? (
        <TokenStep
          token={token}
          onNext={() => {
            setStep('recipes');
          }}
        />
      ) : null}
      {step === 'recipes' && token !== null ? (
        <RecipesStep token={token} scope={scope} onDone={close} />
      ) : null}
    </div>
  );
}

export function AiConnectDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const [busy, setBusy] = useState(false);
  const [tokenOnScreen, setTokenOnScreen] = useState(false);
  const [confirmingClose, setConfirmingClose] = useState(false);
  const contentRef = useRef<HTMLDivElement>(null);

  const closeNow = () => {
    setConfirmingClose(false);
    setTokenOnScreen(false);
    onOpenChange(false);
  };

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          if (busy && !next) return;
          if (!next && tokenOnScreen) {
            setConfirmingClose(true);
            return;
          }
          onOpenChange(next);
        }}
      >
        <DialogContent ref={contentRef} closeLabel={t('common.close')} size="lg">
          <ConnectBody close={closeNow} setBusy={setBusy} onTokenOnScreen={setTokenOnScreen} />
        </DialogContent>
      </Dialog>
      <AlertDialog open={open && confirmingClose} onOpenChange={setConfirmingClose}>
        <AlertDialogContent
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const step = contentRef.current?.querySelector<HTMLElement>('[data-step-focus]');
            (step ?? contentRef.current)?.focus();
          }}
        >
          <AlertDialogTitle>{t('ai.settings.connect.closeConfirm.title')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('ai.settings.connect.closeConfirm.description')}
          </AlertDialogDescription>
          <div className="flex flex-wrap justify-end gap-2">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('ai.settings.connect.closeConfirm.keep')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" onClick={closeNow}>
                {t('ai.settings.connect.closeConfirm.confirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}
