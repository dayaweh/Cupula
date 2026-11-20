import { LIMITS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, Input, Kbd, Select } from '@cupula/ui';
import { Plus } from 'lucide-react';
import { useRef, useState, type SyntheticEvent } from 'react';

export type QuickAddWhen = 'today' | 'no_date';

export interface QuickAddInput {
  readonly title: string;
  readonly dueDate: string | null;
}

export interface QuickAddProps {
  readonly today: string;
  readonly pending: boolean;
  readonly onCreate: (input: QuickAddInput) => Promise<void>;
}

export function QuickAdd({ today, pending, onCreate }: QuickAddProps) {
  const t = useT();
  const [text, setText] = useState('');
  const [when, setWhen] = useState<QuickAddWhen>('today');
  const field = useRef<HTMLInputElement>(null);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = text.replace(/\s+/gu, ' ').trim().slice(0, LIMITS.taskTitle);
    if (title.length === 0) {
      field.current?.focus();
      return;
    }
    void (async () => {
      try {
        await onCreate({ title, dueDate: when === 'today' ? today : null });
        setText('');
        field.current?.focus();
      } catch {
        field.current?.focus();
      }
    })();
  };

  return (
    <form
      aria-label={t('calendar.tasks.quickAdd.formLabel')}
      onSubmit={submit}
      className="grid gap-3 rounded-xl border border-line bg-surface p-card shadow-card sm:grid-cols-[minmax(0,1fr)_minmax(0,11rem)_auto] sm:items-end"
    >
      <Field label={t('calendar.tasks.quickAdd.label')}>
        <Input
          ref={field}
          maxLength={LIMITS.taskTitle}
          dir="auto"
          value={text}
          placeholder={t('calendar.tasks.quickAdd.placeholder')}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </Field>
      <Field label={t('calendar.tasks.quickAdd.when')}>
        <Select
          value={when}
          onChange={(event) => {
            setWhen(event.target.value === 'no_date' ? 'no_date' : 'today');
          }}
        >
          <option value="today">{t('calendar.tasks.quickAdd.today')}</option>
          <option value="no_date">{t('calendar.tasks.quickAdd.noDate')}</option>
        </Select>
      </Field>
      <Button
        type="submit"
        loading={pending}
        disabled={text.trim().length === 0}
        iconStart={<Plus aria-hidden="true" />}
      >
        {t('calendar.tasks.quickAdd.action')}
      </Button>
      <p className="flex min-w-0 items-center gap-1.5 text-sm text-ink-3 sm:col-span-3">
        <Kbd>Enter</Kbd>
        <span>{t('calendar.tasks.quickAdd.hint')}</span>
      </p>
    </form>
  );
}
