import {
  LIMITS,
  PERSON_INTERACTION_KINDS,
  personInteractionCreateInputSchema,
  personInteractionUpdateInputSchema,
  type PersonDetail,
  type PersonInteraction,
  type PersonInteractionKind,
} from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, Field, Input, Select, Textarea, useToast } from '@cupula/ui';
import { CalendarDays } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useAddPersonInteraction,
  usePersonInteractions,
  useRemovePersonInteraction,
  useUpdatePersonInteraction,
} from '../../api/people-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { formatDay, interactionKindLabel } from './person-detail-format.ts';
import { undoPersonActivity } from './person-undo.ts';
import { todayDayKey } from './people-format.ts';

export interface PersonInteractionsProps {
  readonly person: PersonDetail;
}

interface EditState {
  readonly id: string;
  readonly revision: number;
  readonly kind: PersonInteractionKind;
  readonly occurredOn: string;
  readonly summary: string;
}

export function PersonInteractions({ person }: PersonInteractionsProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const query = usePersonInteractions(person.id);
  const add = useAddPersonInteraction();
  const update = useUpdatePersonInteraction();
  const remove = useRemovePersonInteraction();
  const items = (query.data?.pages ?? []).flatMap((page) => page.items);

  const [kind, setKind] = useState<PersonInteractionKind>('call');
  const [occurredOn, setOccurredOn] = useState(todayDayKey());
  const [summary, setSummary] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [editing, setEditing] = useState<EditState | null>(null);

  const submitAdd = () => {
    const parsed = personInteractionCreateInputSchema.safeParse({ kind, occurredOn, summary });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t('people.interactions.invalidDate'));
      return;
    }
    setError(null);
    add.mutate(
      { id: person.id, input: parsed.data },
      {
        onSuccess: () => {
          setSummary('');
          setOccurredOn(todayDayKey());
          toast({ tone: 'success', title: t('people.interactions.added') });
        },
        onError: (failure) => {
          notifyError(failure, t('people.interactions.addFailed'));
        },
      },
    );
  };

  const submitEdit = () => {
    if (editing === null) return;
    const parsed = personInteractionUpdateInputSchema.safeParse({
      baseRevision: editing.revision,
      kind: editing.kind,
      occurredOn: editing.occurredOn,
      summary: editing.summary,
    });
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? t('people.interactions.invalidDate'));
      return;
    }
    setError(null);
    update.mutate(
      { id: person.id, interactionId: editing.id, input: parsed.data },
      {
        onSuccess: () => {
          setEditing(null);
          toast({ tone: 'success', title: t('people.interactions.saved') });
        },
        onError: (failure) => {
          notifyError(failure, t('people.interactions.saveFailed'));
        },
      },
    );
  };

  const removeItem = (item: PersonInteraction) => {
    remove.mutate(
      { id: person.id, interactionId: item.id },
      {
        onSuccess: () => {
          toast({
            tone: 'neutral',
            title: t('people.interactions.deleted'),
            action: {
              label: t('people.person.undo'),
              altText: t('people.interactions.undoAlt'),
              onClick: () => {
                void (async () => {
                  try {
                    const restored = await undoPersonActivity(
                      ['person_interaction_delete'],
                      item.id,
                    );
                    if (!restored) {
                      toast({ tone: 'danger', title: t('people.person.undoFailed') });
                      return;
                    }
                    await query.refetch();
                    toast({ tone: 'success', title: t('people.person.undone') });
                  } catch (failure) {
                    notifyError(failure, t('people.person.undoFailed'));
                  }
                })();
              },
            },
          });
        },
        onError: (failure) => {
          notifyError(failure, t('people.interactions.deleteFailed'));
        },
      },
    );
  };

  return (
    <div role="region" aria-label={t('people.interactions.label')} className="grid gap-4">
      <Card padding="md" className="grid content-start gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.interactions.addTitle')}
        </h2>
        <form
          className="grid gap-3 sm:grid-cols-[minmax(0,10rem)_minmax(0,12rem)_minmax(0,1fr)_auto] sm:items-end"
          aria-label={t('people.interactions.addTitle')}
          noValidate
          onSubmit={(event) => {
            event.preventDefault();
            submitAdd();
          }}
        >
          <Field label={t('people.interactions.kind')}>
            <Select
              value={kind}
              onChange={(event) => {
                setKind(event.target.value as PersonInteractionKind);
              }}
            >
              {PERSON_INTERACTION_KINDS.map((option) => (
                <option key={option} value={option}>
                  {interactionKindLabel(t, option)}
                </option>
              ))}
            </Select>
          </Field>
          <Field label={t('people.interactions.date')} help={t('people.interactions.dateHint')}>
            <Input
              type="date"
              value={occurredOn}
              max={todayDayKey()}
              onChange={(event) => {
                setOccurredOn(event.target.value);
              }}
            />
          </Field>
          <Field label={t('people.interactions.summary')}>
            <Textarea
              size="sm"
              value={summary}
              maxLength={LIMITS.personInteractionSummary}
              placeholder={t('people.interactions.summaryPlaceholder')}
              onChange={(event) => {
                setSummary(event.target.value);
              }}
            />
          </Field>
          <Button type="submit" loading={add.isPending} className="max-sm:min-h-11">
            {t('people.interactions.add')}
          </Button>
        </form>
        {error === null ? null : (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {error}
          </p>
        )}
      </Card>

      <Card padding="md" className="grid content-start gap-3">
        {query.isPending ? (
          <LoadingRows label={t('people.interactions.loading')} rows={3} />
        ) : query.isError ? (
          <LoadError
            title={t('people.interactions.errorTitle')}
            error={query.error}
            size="sm"
            onRetry={() => {
              void query.refetch();
            }}
          />
        ) : items.length === 0 ? (
          <div className="grid gap-1">
            <p className="text-md font-medium text-ink">{t('people.interactions.emptyTitle')}</p>
            <p className="text-sm text-ink-3">{t('people.interactions.emptyDescription')}</p>
          </div>
        ) : (
          <ul className="grid gap-4">
            {items.map((item) => (
              <li key={`${item.derived ? 'event' : 'manual'}-${item.id}`} className="grid gap-1">
                {editing?.id === item.id ? (
                  <form
                    className="grid gap-3 rounded-lg border border-line bg-surface-2 p-3"
                    aria-label={t('people.interactions.edit')}
                    noValidate
                    onSubmit={(event) => {
                      event.preventDefault();
                      submitEdit();
                    }}
                  >
                    <div className="grid gap-2 sm:grid-cols-2">
                      <Field label={t('people.interactions.kind')}>
                        <Select
                          value={editing.kind}
                          onChange={(event) => {
                            setEditing({
                              ...editing,
                              kind: event.target.value as PersonInteractionKind,
                            });
                          }}
                        >
                          {PERSON_INTERACTION_KINDS.map((option) => (
                            <option key={option} value={option}>
                              {interactionKindLabel(t, option)}
                            </option>
                          ))}
                        </Select>
                      </Field>
                      <Field label={t('people.interactions.date')}>
                        <Input
                          type="date"
                          value={editing.occurredOn}
                          max={todayDayKey()}
                          onChange={(event) => {
                            setEditing({ ...editing, occurredOn: event.target.value });
                          }}
                        />
                      </Field>
                    </div>
                    <Field label={t('people.interactions.summary')}>
                      <Textarea
                        size="sm"
                        value={editing.summary}
                        maxLength={LIMITS.personInteractionSummary}
                        onChange={(event) => {
                          setEditing({ ...editing, summary: event.target.value });
                        }}
                      />
                    </Field>
                    <div className="flex flex-wrap gap-2">
                      <Button type="submit" size="sm" loading={update.isPending}>
                        {t('people.interactions.save')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setEditing(null);
                          setError(null);
                        }}
                      >
                        {t('common.cancel')}
                      </Button>
                    </div>
                  </form>
                ) : (
                  <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <p className="text-sm font-medium text-ink">
                      {interactionKindLabel(t, item.kind)}
                    </p>
                    <time dateTime={item.occurredOn} className="text-sm text-ink-3 tabular-nums">
                      {formatDay(item.occurredOn)}
                    </time>
                    {item.derived ? (
                      <Badge tone="area" size="sm">
                        <CalendarDays aria-hidden="true" />
                        {t('people.interactions.derivedBadge')}
                      </Badge>
                    ) : null}
                  </div>
                )}

                {editing?.id === item.id ? null : (
                  <p className="text-md break-words text-pretty text-ink-2">
                    <bdi>{item.summary}</bdi>
                  </p>
                )}

                {item.derived ? (
                  <p>
                    <Link
                      to={`/calendario?evento=${encodeURIComponent(item.eventId)}`}
                      className="text-sm text-action-ink hover:underline"
                    >
                      {t('people.interactions.openEvent')}
                    </Link>
                  </p>
                ) : editing?.id === item.id ? null : (
                  <div className="flex flex-wrap gap-1">
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      aria-label={t('people.interactions.editAlt', {
                        day: formatDay(item.occurredOn),
                      })}
                      onClick={() => {
                        setError(null);
                        setEditing({
                          id: item.id,
                          revision: item.revision,
                          kind: item.kind,
                          occurredOn: item.occurredOn,
                          summary: item.summary,
                        });
                      }}
                    >
                      {t('people.interactions.edit')}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="ghost"
                      className="text-danger-ink"
                      aria-label={t('people.interactions.deleteAlt', {
                        day: formatDay(item.occurredOn),
                      })}
                      loading={remove.isPending}
                      onClick={() => {
                        removeItem(item);
                      }}
                    >
                      {t('people.interactions.delete')}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
        {query.hasNextPage ? (
          <div>
            <Button
              type="button"
              size="sm"
              variant="secondary"
              loading={query.isFetchingNextPage}
              onClick={() => {
                void query.fetchNextPage();
              }}
            >
              {t('people.interactions.loadMore')}
            </Button>
          </div>
        ) : null}
      </Card>
    </div>
  );
}
