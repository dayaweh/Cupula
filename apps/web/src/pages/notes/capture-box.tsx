import { useT } from '@cupula/i18n/react';
import { Button, Field, Kbd, Textarea, useToast } from '@cupula/ui';
import { Inbox } from 'lucide-react';
import { useRef, useState, type KeyboardEvent, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreatePage } from '../../api/notes-hooks.ts';

export function CaptureBox() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreatePage();
  const [text, setText] = useState('');
  const field = useRef<HTMLTextAreaElement>(null);

  const submit = () => {
    const title = text.replace(/\s+/gu, ' ').trim().slice(0, 300);
    if (title.length === 0) {
      field.current?.focus();
      return;
    }
    create.mutate(
      { title, inbox: true },
      {
        onSuccess: () => {
          setText('');
          field.current?.focus();
          toast({ tone: 'success', title: t('notes.capture.saved') });
        },
        onError: (error) => {
          notifyError(error, t('notes.capture.failed'));
        },
      },
    );
  };

  const onSubmit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    submit();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    // `isComposing` protege quem digita com teclado de composição (acentos e emojis).
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault();
      submit();
    }
  };

  return (
    <form
      aria-label={t('notes.capture.label')}
      onSubmit={onSubmit}
      className="grid gap-3 rounded-xl border border-line bg-surface p-card shadow-card"
    >
      <Field label={t('notes.capture.label')}>
        <Textarea
          ref={field}
          rows={2}
          maxLength={300}
          dir="auto"
          value={text}
          placeholder={t('notes.capture.placeholder')}
          onChange={(event) => {
            setText(event.target.value);
          }}
          onKeyDown={onKeyDown}
        />
      </Field>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="flex min-w-0 items-center gap-1.5 text-sm text-ink-3">
          <Kbd>{t('notes.capture.enterKey')}</Kbd>
          <span>{t('notes.capture.hint')}</span>
        </p>
        <Button
          type="submit"
          size="sm"
          loading={create.isPending}
          disabled={text.trim().length === 0}
          iconStart={<Inbox aria-hidden="true" />}
        >
          {t('notes.capture.save')}
        </Button>
      </div>
    </form>
  );
}
