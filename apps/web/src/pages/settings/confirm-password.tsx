import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
} from '@cupula/ui';
import { useRef, useState, type ReactNode, type SyntheticEvent } from 'react';
import { isApiError } from '../../api/client.ts';
import { PasswordInput, formatCountdown } from '../../session/auth-screens.tsx';

export interface ConfirmPasswordDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  help?: string;
  /**
   * Faz a ação com a senha. Senha errada (401) e espera do limite (429) ficam no diálogo;
   * qualquer outro erro fecha o diálogo e vai para `onError`.
   */
  onConfirm: (password: string) => Promise<unknown>;
  onError: (error: unknown) => void;
}

interface FormProps extends Omit<ConfirmPasswordDialogProps, 'open' | 'onOpenChange'> {
  pending: boolean;
  setPending: (pending: boolean) => void;
  close: () => void;
}

/**
 * O formulário só existe com o diálogo aberto (o conteúdo é desmontado ao fechar): a senha,
 * a visibilidade e o erro nascem vazios a cada abertura e somem junto com ele.
 */
function ConfirmPasswordForm({
  title,
  description,
  confirmLabel,
  help,
  onConfirm,
  onError,
  pending,
  setPending,
  close,
}: FormProps) {
  const t = useT();
  const [password, setPassword] = useState('');
  const [visible, setVisible] = useState(false);
  const [error, setError] = useState<string | undefined>();
  const input = useRef<HTMLInputElement>(null);

  const submit = async (event: SyntheticEvent) => {
    event.preventDefault();
    if (pending) return;
    if (password === '') {
      setError(t('settings.reauth.required'));
      input.current?.focus();
      return;
    }
    // A senha sai do campo assim que é enviada.
    const typed = password;
    setPassword('');
    setVisible(false);
    setError(undefined);
    setPending(true);
    try {
      await onConfirm(typed);
      setPending(false);
      close();
    } catch (failure) {
      setPending(false);
      if (isApiError(failure) && failure.status === 401) {
        setError(t('settings.reauth.invalid'));
        input.current?.focus();
      } else if (isApiError(failure) && failure.status === 429) {
        setError(
          t('settings.reauth.rateLimited', {
            time: formatCountdown(failure.retryAfterMs ?? 30_000),
          }),
        );
        input.current?.focus();
      } else {
        close();
        onError(failure);
      }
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
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{description}</DialogDescription>
      </DialogHeader>
      <Field label={t('settings.reauth.password')} help={help} error={error} required>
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
            setError(undefined);
          }}
        />
      </Field>
      <DialogFooter>
        <Button variant="secondary" disabled={pending} onClick={close}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={pending}>
          {confirmLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/**
 * Pede a senha mestra de novo antes de uma ação sensível (trocar a pasta de backup,
 * exportar em claro). A senha vive só no estado do formulário aberto, nunca em cache,
 * armazenamento ou URL.
 */
export function ConfirmPasswordDialog({ open, onOpenChange, ...form }: ConfirmPasswordDialogProps) {
  const t = useT();
  const [pending, setPending] = useState(false);

  const change = (next: boolean) => {
    // Com o pedido em andamento, o diálogo não fecha: o resultado ainda vai aparecer nele.
    if (pending && !next) return;
    onOpenChange(next);
  };

  return (
    <Dialog open={open} onOpenChange={change}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <ConfirmPasswordForm
          {...form}
          pending={pending}
          setPending={setPending}
          close={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}
