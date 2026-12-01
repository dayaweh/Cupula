import type { Quote, Settings } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, IconButton, Input, Switch, useToast } from '@cupula/ui';
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import {
  useCreateQuote,
  useDeleteQuote,
  useQuotes,
  useReorderQuotes,
  useUpdateQuote,
} from '../../api/quotes-hooks.ts';
import { SettingsCard } from './parts.tsx';

interface Editing {
  readonly id: string;
  readonly text: string;
  readonly author: string;
}

function QuoteForm({
  title,
  initial,
  pending,
  submitLabel,
  onSubmit,
  onCancel,
}: {
  title: string;
  initial: { text: string; author: string };
  pending: boolean;
  submitLabel: string;
  onSubmit: (values: { text: string; author: string }) => void;
  onCancel: () => void;
}) {
  const t = useT();
  const [text, setText] = useState(initial.text);
  const [author, setAuthor] = useState(initial.author);
  return (
    <form
      className="grid gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        const clean = text.trim();
        if (clean === '') return;
        onSubmit({ text: clean, author: author.trim() });
      }}
    >
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h4 className="text-md font-medium text-ink">{title}</h4>
      </div>
      <Field label={t('settings.quotes.text')}>
        <Input
          value={text}
          maxLength={500}
          placeholder={t('settings.quotes.textPlaceholder')}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
      </Field>
      <Field label={t('settings.quotes.author')} hint={t('common.optional')}>
        <Input
          value={author}
          maxLength={120}
          placeholder={t('settings.quotes.authorPlaceholder')}
          onChange={(event) => {
            setAuthor(event.target.value);
          }}
        />
      </Field>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" size="sm" loading={pending} disabled={text.trim() === ''}>
          {submitLabel}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={onCancel}>
          {t('settings.quotes.cancel')}
        </Button>
      </div>
    </form>
  );
}

export function QuotesSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const quotes = useQuotes();
  const create = useCreateQuote();
  const update = useUpdateQuote();
  const remove = useDeleteQuote();
  const reorder = useReorderQuotes();
  const [editing, setEditing] = useState<Editing | null>(null);

  const items: readonly Quote[] = quotes.data?.items ?? [];

  const notify = (title: string) => {
    toast({ tone: 'success', title });
  };

  return (
    <SettingsCard title={t('settings.quotes.title')} description={t('settings.quotes.description')}>
      <div className="grid gap-5">
        <div className="grid gap-2">
          <div className="flex items-center gap-3">
            <Switch
              checked={settings.quotes.builtIn}
              aria-label={t('settings.quotes.builtIn')}
              disabled={patch.isPending}
              onCheckedChange={(checked) => {
                patch.mutate(
                  { quotes: { builtIn: checked } },
                  {
                    onSuccess: () => {
                      notify(t('settings.saved'));
                    },
                    onError: (error) => {
                      notifyError(error, t('errors.saveFailed'));
                    },
                  },
                );
              }}
            />
            <span className="text-md text-ink">{t('settings.quotes.builtIn')}</span>
          </div>
          <p className="text-sm text-pretty text-ink-3">{t('settings.quotes.builtInHelp')}</p>
        </div>

        <div className="grid gap-3">
          <div className="grid gap-0.5">
            <h4 className="text-md font-medium text-ink">{t('settings.quotes.own')}</h4>
            <p className="text-sm text-pretty text-ink-3">{t('settings.quotes.ownHelp')}</p>
          </div>

          {items.length === 0 ? (
            <p className="text-sm text-ink-3">{t('settings.quotes.empty')}</p>
          ) : (
            <ul
              aria-label={t('settings.quotes.own')}
              className="divide-y divide-line rounded-md border border-line"
            >
              {items.map((quote, index) => (
                <li key={quote.id} className="flex items-center gap-2 px-3 py-2">
                  <span className="w-0 min-w-0 flex-1 text-md text-ink">
                    <span className="block truncate">{quote.text}</span>
                    {quote.author === null ? null : (
                      <span className="block truncate text-xs text-ink-3">{quote.author}</span>
                    )}
                  </span>
                  <IconButton
                    size="sm"
                    label={t('settings.quotes.moveUp', { index: index + 1 })}
                    disabled={index === 0 || reorder.isPending}
                    onClick={() => {
                      const ids = items.map((item) => item.id);
                      const previous = ids[index - 1];
                      const current = ids[index];
                      if (previous === undefined || current === undefined) return;
                      ids[index - 1] = current;
                      ids[index] = previous;
                      reorder.mutate(ids, {
                        onError: (error) => {
                          notifyError(error, t('settings.quotes.failed'));
                        },
                      });
                    }}
                  >
                    <ArrowUp aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t('settings.quotes.moveDown', { index: index + 1 })}
                    disabled={index === items.length - 1 || reorder.isPending}
                    onClick={() => {
                      const ids = items.map((item) => item.id);
                      const next = ids[index + 1];
                      const current = ids[index];
                      if (next === undefined || current === undefined) return;
                      ids[index + 1] = current;
                      ids[index] = next;
                      reorder.mutate(ids, {
                        onError: (error) => {
                          notifyError(error, t('settings.quotes.failed'));
                        },
                      });
                    }}
                  >
                    <ArrowDown aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t('settings.quotes.editLabel', { index: index + 1 })}
                    onClick={() => {
                      setEditing({ id: quote.id, text: quote.text, author: quote.author ?? '' });
                    }}
                  >
                    <Pencil aria-hidden="true" />
                  </IconButton>
                  <IconButton
                    size="sm"
                    label={t('settings.quotes.deleteLabel', { index: index + 1 })}
                    disabled={remove.isPending}
                    onClick={() => {
                      remove.mutate(quote.id, {
                        onSuccess: () => {
                          if (editing?.id === quote.id) setEditing(null);
                          notify(t('settings.quotes.deleted'));
                        },
                        onError: (error) => {
                          notifyError(error, t('settings.quotes.failed'));
                        },
                      });
                    }}
                  >
                    <Trash2 aria-hidden="true" />
                  </IconButton>
                </li>
              ))}
            </ul>
          )}

          {editing === null ? (
            <QuoteForm
              key={items.length}
              title={t('settings.quotes.addTitle')}
              initial={{ text: '', author: '' }}
              pending={create.isPending}
              submitLabel={t('settings.quotes.add')}
              onSubmit={(values) => {
                create.mutate(
                  { text: values.text, author: values.author === '' ? null : values.author },
                  {
                    onSuccess: () => {
                      notify(t('settings.quotes.created'));
                    },
                    onError: (error) => {
                      notifyError(error, t('settings.quotes.failed'));
                    },
                  },
                );
              }}
              onCancel={() => {
                setEditing(null);
              }}
            />
          ) : (
            <QuoteForm
              key={editing.id}
              title={t('settings.quotes.editTitle')}
              initial={{ text: editing.text, author: editing.author }}
              pending={update.isPending}
              submitLabel={t('settings.quotes.save')}
              onSubmit={(values) => {
                update.mutate(
                  {
                    id: editing.id,
                    input: {
                      text: values.text,
                      author: values.author === '' ? null : values.author,
                    },
                  },
                  {
                    onSuccess: () => {
                      setEditing(null);
                      notify(t('settings.quotes.updated'));
                    },
                    onError: (error) => {
                      notifyError(error, t('settings.quotes.failed'));
                    },
                  },
                );
              }}
              onCancel={() => {
                setEditing(null);
              }}
            />
          )}
          <p className="text-sm text-ink-3">
            <Plus aria-hidden="true" className="mr-1 inline size-3.5" />
            {t('settings.quotes.limit')}
          </p>
        </div>
      </div>
    </SettingsCard>
  );
}
