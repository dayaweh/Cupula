import type { Reminder } from '@cupula/contracts';
import { formatDateTime, formatDayLabel, formatTime, parseLocalDateTime } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  Badge,
  Button,
  Card,
  CardHeader,
  CardTitle,
  EmptyState,
  Field,
  IconButton,
  InboxIllustration,
  Input,
  Separator,
  useToast,
} from '@cupula/ui';
import { AlarmClock, Check, Plus, Trash2 } from 'lucide-react';
import { useEffect, useRef, useState, type SyntheticEvent } from 'react';
import { useSearchParams } from 'react-router';
import { useErrorToast } from '../api/feedback.ts';
import {
  useCreateReminder,
  useDeleteReminder,
  useReminders,
  useUpdateReminder,
} from '../api/hooks.ts';
import { LoadError, LoadingRows } from './query-state.tsx';

function ReminderRow({
  reminder,
  now,
  highlighted,
  actionRef,
}: {
  reminder: Reminder;
  now: number;
  highlighted: boolean;
  actionRef: (node: HTMLButtonElement | null) => void;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateReminder();
  const remove = useDeleteReminder();
  const overdue = reminder.status === 'fired' || reminder.dueAt < now;
  const busy = update.isPending || remove.isPending;

  return (
    <li
      data-highlighted={highlighted ? 'true' : undefined}
      className="group flex min-h-row items-center gap-3 py-2 transition-colors duration-(--dur-1) ease-soft data-[highlighted=true]:bg-surface-2"
    >
      <button
        ref={actionRef}
        type="button"
        aria-label={t('reminders.markDone', { title: reminder.title })}
        disabled={busy}
        onClick={() => {
          update.mutate(
            { id: reminder.id, input: { status: 'done' } },
            {
              onSuccess: () => {
                toast({ tone: 'success', title: t('reminders.done') });
              },
              onError: (error) => {
                notifyError(error, t('reminders.updateFailed'));
              },
            },
          );
        }}
        className="grid size-5 shrink-0 place-items-center rounded-full border-[1.5px] border-control bg-surface text-transparent transition-[border-color,color,background-color,scale] duration-(--dur-1) ease-soft hover:border-action hover:text-action active:scale-90 disabled:opacity-50"
      >
        <Check aria-hidden="true" strokeWidth={3} className="size-3" />
      </button>
      <div className="grid min-w-0 flex-1 gap-0.5 sm:flex sm:items-baseline sm:gap-3">
        <span className="min-w-0 truncate text-base text-ink sm:flex-1">
          <bdi>{reminder.title}</bdi>
        </span>
        <span className="flex shrink-0 items-center gap-2">
          {overdue ? (
            <Badge tone="warning" size="sm">
              {t('reminders.overdue')}
            </Badge>
          ) : null}
          <time
            dateTime={new Date(reminder.dueAt).toISOString()}
            title={formatDateTime(reminder.dueAt)}
            className="text-sm text-ink-3 tabular-nums"
          >
            {t('common.dateAtTime', {
              date: formatDayLabel(reminder.dueAt, now),
              time: formatTime(reminder.dueAt),
            })}
          </time>
        </span>
      </div>
      <IconButton
        size="sm"
        label={t('reminders.remove', { title: reminder.title })}
        disabled={busy}
        className="text-ink-3"
        onClick={() => {
          remove.mutate(reminder.id, {
            onSuccess: () => {
              toast({ title: t('reminders.removed') });
            },
            onError: (error) => {
              notifyError(error, t('reminders.removeFailed'));
            },
          });
        }}
      >
        <Trash2 aria-hidden="true" />
      </IconButton>
    </li>
  );
}

function ReminderForm() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateReminder();
  const [title, setTitle] = useState('');
  const [when, setWhen] = useState('');
  const [errors, setErrors] = useState<{ title?: string; when?: string }>({});
  const titleInput = useRef<HTMLInputElement>(null);
  const whenInput = useRef<HTMLInputElement>(null);

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const cleanTitle = title.trim();
    const dueAt = parseLocalDateTime(when);
    const found: { title?: string; when?: string } = {};
    if (cleanTitle.length === 0) found.title = t('reminders.titleRequired');
    if (dueAt === null) found.when = t('reminders.whenRequired');
    setErrors(found);
    if (found.title) titleInput.current?.focus();
    else if (found.when) whenInput.current?.focus();
    if (cleanTitle.length === 0 || dueAt === null) return;

    create.mutate(
      { title: cleanTitle, dueAt },
      {
        onSuccess: () => {
          setTitle('');
          setWhen('');
          toast({ tone: 'success', title: t('reminders.created') });
          titleInput.current?.focus();
        },
        onError: (error) => {
          notifyError(error, t('reminders.createFailed'));
        },
      },
    );
  };

  return (
    <form noValidate aria-label={t('reminders.formLabel')} onSubmit={submit} className="@container">
      <div className="grid gap-3 @xl:grid-cols-[minmax(0,1fr)_13.5rem_auto] @xl:items-start">
        <Field label={t('reminders.fieldTitle')} error={errors.title}>
          <Input
            ref={titleInput}
            value={title}
            maxLength={300}
            placeholder={t('reminders.fieldTitlePlaceholder')}
            onChange={(event) => {
              setTitle(event.target.value);
            }}
          />
        </Field>
        <Field label={t('reminders.fieldWhen')} error={errors.when}>
          <Input
            ref={whenInput}
            type="datetime-local"
            value={when}
            onChange={(event) => {
              setWhen(event.target.value);
            }}
          />
        </Field>
        <div className="grid gap-1.5">
          <span aria-hidden="true" className="text-md @max-xl:hidden">
            &nbsp;
          </span>
          <Button type="submit" loading={create.isPending} iconStart={<Plus aria-hidden="true" />}>
            {t('reminders.add')}
          </Button>
        </div>
      </div>
    </form>
  );
}

export function RemindersCard() {
  const t = useT();
  const [params] = useSearchParams();
  const reminders = useReminders();
  const linkedReminderId = params.get('lembrete');
  const actions = useRef(new Map<string, HTMLButtonElement>());
  const focusedLinkedId = useRef<string | null>(null);
  const [now] = useState(() => Date.now());
  const open = (reminders.data?.pages.flatMap((page) => page.items) ?? [])
    .filter((reminder) => reminder.status === 'pending' || reminder.status === 'fired')
    .sort((a, b) => a.dueAt - b.dueAt);

  useEffect(() => {
    if (linkedReminderId === null) return;
    if (open.some((reminder) => reminder.id === linkedReminderId)) return;
    if (!reminders.hasNextPage || reminders.isFetchingNextPage) return;
    void reminders.fetchNextPage();
  }, [linkedReminderId, open, reminders]);

  useEffect(() => {
    if (linkedReminderId === null || focusedLinkedId.current === linkedReminderId) return;
    const action = actions.current.get(linkedReminderId);
    if (action === undefined) return;
    focusedLinkedId.current = linkedReminderId;
    action.scrollIntoView({ block: 'center' });
    action.focus();
  }, [linkedReminderId, open]);

  const countLabel = reminders.hasNextPage
    ? t('reminders.countMore', { count: open.length })
    : t('reminders.count', { count: open.length });

  return (
    <Card padding="lg" aria-labelledby="lembretes-titulo" role="region">
      <CardHeader>
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <AlarmClock aria-hidden="true" className="size-5" />
        </span>
        <CardTitle id="lembretes-titulo">{t('reminders.title')}</CardTitle>
        {reminders.isSuccess ? <span className="text-sm text-ink-3">{countLabel}</span> : null}
      </CardHeader>

      {reminders.isPending ? (
        <LoadingRows label={t('reminders.loading')} />
      ) : reminders.isError ? (
        <LoadError
          size="sm"
          title={t('reminders.errorTitle')}
          error={reminders.error}
          onRetry={() => {
            void reminders.refetch();
          }}
        />
      ) : open.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={<InboxIllustration className="illustration" />}
          title={t('reminders.emptyTitle')}
          description={t('reminders.emptyDescription')}
        />
      ) : (
        <>
          <ul className="divide-y divide-line">
            {open.map((reminder) => (
              <ReminderRow
                key={reminder.id}
                reminder={reminder}
                now={now}
                highlighted={reminder.id === linkedReminderId}
                actionRef={(node) => {
                  if (node === null) actions.current.delete(reminder.id);
                  else actions.current.set(reminder.id, node);
                }}
              />
            ))}
          </ul>
          {reminders.hasNextPage ? (
            <Button
              variant="secondary"
              size="sm"
              className="mt-3"
              loading={reminders.isFetchingNextPage}
              onClick={() => {
                void reminders.fetchNextPage();
              }}
            >
              {t('reminders.loadMore')}
            </Button>
          ) : null}
        </>
      )}

      {reminders.isError ? null : (
        <>
          <Separator className="my-5" />
          <ReminderForm />
        </>
      )}
    </Card>
  );
}
