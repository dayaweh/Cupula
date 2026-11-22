import type { Circle } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Field,
  Input,
  Select,
  useToast,
} from '@cupula/ui';
import { useEffect, useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreatePerson } from '../../api/people-hooks.ts';

export const NEW_PERSON_SHORTCUT = 'N';

function isTypingTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  return target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT';
}

export function useNewPersonShortcut(onOpen: () => void, enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.repeat) return;
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      if (event.key.toLowerCase() !== 'n') return;
      if (isTypingTarget(event.target)) return;
      event.preventDefault();
      onOpen();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [enabled, onOpen]);
}

export interface QuickCreatePersonProps {
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly circles: readonly Circle[];
  readonly onMore?: (() => void) | undefined;
}

export function QuickCreatePerson({ open, onOpenChange, circles, onMore }: QuickCreatePersonProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreatePerson();
  const [name, setName] = useState('');
  const [nickname, setNickname] = useState('');
  const [circleId, setCircleId] = useState('');
  const [error, setError] = useState('');

  const reset = () => {
    setName('');
    setNickname('');
    setCircleId('');
    setError('');
  };

  const changeOpen = (next: boolean) => {
    if (!next) reset();
    onOpenChange(next);
  };

  const submit = () => {
    const trimmed = name.trim();
    if (trimmed === '') {
      setError(t('people.quickCreate.nameRequired'));
      return;
    }
    setError('');
    const trimmedNickname = nickname.trim();
    create.mutate(
      {
        name: trimmed,
        ...(trimmedNickname === '' ? {} : { nickname: trimmedNickname }),
        ...(circleId === '' ? {} : { circleIds: [circleId] }),
      },
      {
        onSuccess: () => {
          reset();
          onOpenChange(false);
          toast({ tone: 'success', title: t('people.quickCreate.created') });
        },
        onError: (failure) => {
          notifyError(failure, t('people.quickCreate.failed'));
        },
      },
    );
  };

  return (
    <Dialog open={open} onOpenChange={changeOpen}>
      <DialogContent
        size="sm"
        closeLabel={t('common.close')}
        className="max-sm:h-dvh max-sm:max-w-none max-sm:rounded-none max-sm:border-0 max-sm:p-4"
      >
        <DialogTitle>{t('people.quickCreate.title')}</DialogTitle>
        <DialogDescription>{t('people.quickCreate.description')}</DialogDescription>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            submit();
          }}
        >
          <Field label={t('people.quickCreate.name')} error={error === '' ? undefined : error}>
            <Input
              value={name}
              autoFocus
              required
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.quickCreate.nickname')}>
            <Input
              value={nickname}
              onChange={(event) => {
                setNickname(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.quickCreate.circle')}>
            <Select
              value={circleId}
              onChange={(event) => {
                setCircleId(event.target.value);
              }}
            >
              <option value="">{t('people.quickCreate.noCircle')}</option>
              {circles.map((circle) => (
                <option key={circle.id} value={circle.id}>
                  {circle.name}
                </option>
              ))}
            </Select>
          </Field>
          <div className="flex justify-end gap-2">
            {onMore === undefined ? null : (
              <Button
                type="button"
                variant="secondary"
                className="max-sm:min-h-11"
                onClick={() => {
                  reset();
                  onOpenChange(false);
                  onMore();
                }}
              >
                {t('people.quickCreate.more')}
              </Button>
            )}
            <Button type="submit" disabled={create.isPending}>
              {t('people.quickCreate.submit')}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
