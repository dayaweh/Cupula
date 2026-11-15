import { useT } from '@cupula/i18n/react';
import { Button, Field, Input, Kbd, Select } from '@cupula/ui';
import { Plus } from 'lucide-react';
import { useRef, useState, type SyntheticEvent } from 'react';

/**
 * Captura rápida de tarefa (contrato da fase 2, seções 2.14 e 7.2).
 *
 * Um campo e Enter: o título vira tarefa com prazo de hoje ou sem data, conforme o
 * seletor ao lado. Nada de linguagem natural nesta fase — quem quer hora, prioridade,
 * tags ou subtarefas abre o formulário pelo botão da tela ou pelo item.
 *
 * Em caso de falha o texto fica no campo, e o aviso sai em toast na tela; por isso
 * `onCreate` devolve uma promessa: o campo só limpa quando a tarefa foi criada de fato.
 */

export type QuickAddWhen = 'today' | 'no_date';

export interface QuickAddInput {
  readonly title: string;
  /** `AAAA-MM-DD` de hoje ou `null` para "Sem data". */
  readonly dueDate: string | null;
}

export interface QuickAddProps {
  /** O dia de hoje (`AAAA-MM-DD`) no fuso do app. */
  readonly today: string;
  readonly pending: boolean;
  readonly onCreate: (input: QuickAddInput) => Promise<void>;
}

/** Teto do título no contrato (`LIMITS.taskTitle`); a cópia aqui evita importar o pacote todo. */
const TITLE_LIMIT = 300;

export function QuickAdd({ today, pending, onCreate }: QuickAddProps) {
  const t = useT();
  const [text, setText] = useState('');
  const [when, setWhen] = useState<QuickAddWhen>('today');
  const field = useRef<HTMLInputElement>(null);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const title = text.replace(/\s+/gu, ' ').trim().slice(0, TITLE_LIMIT);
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
        // O aviso já saiu em toast na tela; manter o texto deixa a pessoa tentar de novo.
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
          maxLength={TITLE_LIMIT}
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
