import type { EditorDoc } from '@cupula/contracts';
import { parseLocalDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Field,
  Input,
  Popover,
  PopoverContent,
  PopoverTrigger,
  Select,
  useToast,
} from '@cupula/ui';
import { AlarmClockPlus } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useCreateReminder } from '../../api/hooks.ts';
import { isolateDirection } from './text-isolation.ts';

/**
 * Lembrete preso a um bloco (contrato da fase 1, seções 2.11, 7.2 e 9.5/E3).
 *
 * O bloco não guarda o lembrete: a linha vai para `reminders` com `entityType: 'page'`,
 * `entityId` da nota e `blockId` do trecho escolhido. A lista de trechos vem do documento
 * aberto, então o aviso aponta para um bloco que existe agora; o link da notificação é
 * montado pelo servidor (`/anotacoes/<id>#b-<blockId>`).
 */

interface BlockOption {
  readonly id: string;
  readonly label: string;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nodeText(node: unknown): string {
  if (!isRecord(node)) return '';
  if (node['type'] === 'text' && typeof node['text'] === 'string') return node['text'];
  const content = node['content'];
  return Array.isArray(content) ? content.map(nodeText).join(' ') : '';
}

/** Blocos de topo com `blockId` e algum texto, na ordem do documento (até 50). */
export function blockOptionsOf(doc: EditorDoc): BlockOption[] {
  const options: BlockOption[] = [];
  for (const node of doc.content) {
    if (!isRecord(node)) continue;
    const attrs = node['attrs'];
    const id = isRecord(attrs) && typeof attrs['blockId'] === 'string' ? attrs['blockId'] : null;
    if (id === null) continue;
    const label = nodeText(node).replace(/\s+/gu, ' ').trim().slice(0, 120);
    if (label.length === 0) continue;
    options.push({ id, label });
    if (options.length === 50) break;
  }
  return options;
}

export interface ReminderPickerProps {
  readonly pageId: string;
  readonly pageTitle: string;
  readonly doc: EditorDoc;
  readonly readOnly?: boolean | undefined;
}

export function ReminderPicker({ pageId, pageTitle, doc, readOnly = false }: ReminderPickerProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateReminder();
  const [open, setOpen] = useState(false);
  const [when, setWhen] = useState('');
  const [where, setWhere] = useState('');
  const [title, setTitle] = useState(pageTitle);
  const [errors, setErrors] = useState<{ when?: string; title?: string }>({});
  const blocks = blockOptionsOf(doc);

  const reset = () => {
    setWhen('');
    setWhere('');
    setTitle(pageTitle);
    setErrors({});
  };

  const changeOpen = (next: boolean) => {
    setOpen(next);
    if (next) reset();
  };

  const pickBlock = (blockId: string) => {
    setWhere(blockId);
    const block = blocks.find((item) => item.id === blockId);
    setTitle(block ? block.label : pageTitle);
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = title.trim();
    const dueAt = parseLocalDateTime(when);
    const found: { when?: string; title?: string } = {};
    if (dueAt === null) found.when = t('notes.reminder.whenRequired');
    if (clean.length === 0) found.title = t('notes.reminder.titleRequired');
    setErrors(found);
    if (dueAt === null || clean.length === 0) return;

    create.mutate(
      {
        title: clean,
        dueAt,
        entityType: 'page',
        entityId: pageId,
        ...(where.length > 0 ? { blockId: where } : {}),
      },
      {
        onSuccess: () => {
          setOpen(false);
          reset();
          toast({ tone: 'success', title: t('notes.reminder.created') });
        },
        onError: (error) => {
          notifyError(error, t('notes.reminder.failed'));
        },
      },
    );
  };

  if (readOnly) return null;

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" iconStart={<AlarmClockPlus aria-hidden="true" />}>
          {t('notes.reminder.open')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        size="lg"
        align="end"
        className="max-w-[calc(100vw-1.5rem)] max-lg:[&_button]:min-h-12 max-lg:[&_input]:h-12 max-lg:[&_select]:h-12"
      >
        <form
          noValidate
          aria-label={t('notes.reminder.label')}
          onSubmit={submit}
          className="grid gap-3"
        >
          <Field label={t('notes.reminder.when')} error={errors.when}>
            <Input
              type="datetime-local"
              value={when}
              onChange={(event) => {
                setWhen(event.target.value);
              }}
            />
          </Field>

          <Field label={t('notes.reminder.where')}>
            <Select
              value={where}
              onChange={(event) => {
                pickBlock(event.target.value);
              }}
            >
              <option value="">{t('notes.reminder.wholePage')}</option>
              {blocks.map((block) => (
                <option key={block.id} value={block.id}>
                  {isolateDirection(block.label)}
                </option>
              ))}
            </Select>
          </Field>

          <Field label={t('notes.reminder.titleField')} error={errors.title}>
            <Input
              value={title}
              maxLength={300}
              dir="auto"
              placeholder={t('notes.reminder.titlePlaceholder')}
              onChange={(event) => {
                setTitle(event.target.value);
              }}
            />
          </Field>

          <p className="text-sm text-ink-3">{t('notes.reminder.hint')}</p>
          <div className="flex justify-end">
            <Button type="submit" size="sm" loading={create.isPending}>
              {t('notes.reminder.create')}
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}
