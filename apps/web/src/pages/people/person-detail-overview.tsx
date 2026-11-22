import type { EventSummary, PersonDetail, TaskSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Card, useToast } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ExternalLink, NotebookPen } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useLinkPersonNote, usePersonEvents, usePersonTasks } from '../../api/people-hooks.ts';
import { createPage } from '../../api/notes.ts';
import { NotePickerDialog, type NoteTarget } from '../calendar/note-picker.tsx';
import { formatEventWhen } from './person-detail-format.ts';
import { lastContactLabel, overdueLabel } from './people-format.ts';

const DAY_MS = 24 * 60 * 60 * 1_000;

function eventDestination(event: EventSummary): string {
  return `/calendario?evento=${encodeURIComponent(event.id)}`;
}

function taskDestination(task: TaskSummary): string {
  return `/calendario/tarefas?tarefa=${encodeURIComponent(task.id)}`;
}

export interface PersonDetailOverviewProps {
  readonly person: PersonDetail;
}

export function PersonDetailOverview({ person }: PersonDetailOverviewProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const link = useLinkPersonNote();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [allTasks, setAllTasks] = useState(false);
  const [allEvents, setAllEvents] = useState(false);

  const tasksQuery = usePersonTasks(person.id, 'open');
  const [now] = useState(() => Date.now());
  const window = useMemo(() => ({ from: now - 31 * DAY_MS, to: now + 31 * DAY_MS }), [now]);
  const eventsQuery = usePersonEvents(person.id, window);

  const recentUpcoming = person.recentEvents
    .filter((event) => event.startAt >= now)
    .sort((a, b) => a.startAt - b.startAt)
    .slice(0, 5);
  const recentPast = person.recentEvents
    .filter((event) => event.startAt < now)
    .sort((a, b) => b.startAt - a.startAt)
    .slice(0, 5);
  const allTaskItems = (tasksQuery.data?.pages ?? []).flatMap((page) => page.items);
  const allEventItems = eventsQuery.data?.items ?? [];

  const copy = (value: string) => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(value);
        toast({ tone: 'success', title: t('people.overview.copied') });
      } catch {
        toast({ tone: 'danger', title: t('people.overview.copyFailed') });
      }
    })();
  };

  const applyPage = (pageId: string | null) => {
    link.mutate(
      { id: person.id, input: { pageId, baseRevision: person.revision } },
      {
        onSuccess: () => {
          void client.invalidateQueries({ queryKey: ['pages'] });
        },
        onError: (error) => {
          notifyError(
            error,
            pageId === null ? t('people.overview.unlinkFailed') : t('people.overview.linkFailed'),
          );
        },
      },
    );
  };

  const chooseNote = (target: NoteTarget) => {
    setPickerOpen(false);
    applyPage(target.id);
  };

  const createNote = () => {
    void (async () => {
      try {
        const page = await createPage({ title: person.name });
        applyPage(page.id);
      } catch (error) {
        notifyError(error, t('people.overview.createNoteFailed'));
      }
    })();
  };

  const contacts = [
    ...person.emails.map((email) => ({
      id: `email-${email.id}`,
      label: email.label,
      value: email.address,
      href: `mailto:${email.address}`,
    })),
    ...person.phones.map((phone) => ({
      id: `phone-${phone.id}`,
      label: phone.label,
      value: phone.number,
      href: `tel:${phone.number.replace(/[^\d+]/g, '')}`,
    })),
    ...person.links.map((item) => ({
      id: `link-${item.id}`,
      label: item.label,
      value: item.url,
      href: item.url,
    })),
  ];

  return (
    <div role="region" aria-label={t('people.overview.label')} className="grid min-w-0 gap-4">
      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card padding="md" className="grid content-start gap-3">
          <h2 className="font-display text-lg font-medium text-ink">
            {t('people.overview.contactTitle')}
          </h2>
          {contacts.length === 0 ? (
            <p className="text-sm text-ink-3">{t('people.overview.noContact')}</p>
          ) : (
            <ul className="grid gap-2">
              {contacts.map((item) => (
                <li
                  key={item.id}
                  className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1 text-sm"
                >
                  <span className="shrink-0 text-xs text-ink-3 uppercase">{item.label}</span>
                  <a
                    href={item.href}
                    {...(item.href.startsWith('http')
                      ? { target: '_blank', rel: 'noreferrer noopener' }
                      : {})}
                    className="min-w-0 break-all text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                  >
                    <bdi>{item.value}</bdi>
                  </a>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="ml-auto max-sm:min-h-11"
                    aria-label={t('people.overview.copy', { value: item.value })}
                    onClick={() => {
                      copy(item.value);
                    }}
                  >
                    {t('people.overview.copyShort')}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="md" className="grid content-start gap-3">
          <h2 className="font-display text-lg font-medium text-ink">
            {t('people.overview.noteTitle')}
          </h2>
          {person.page === null ? (
            <p className="text-sm text-ink-3">{t('people.overview.noteEmpty')}</p>
          ) : (
            <p className="flex min-w-0 flex-wrap items-center gap-2 text-md text-ink">
              <NotebookPen aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
              <bdi>{person.page.title}</bdi>
              {person.page.deletedAt === null ? null : (
                <span className="text-sm text-danger-ink">{t('people.overview.noteInTrash')}</span>
              )}
            </p>
          )}
          <div className="flex flex-wrap gap-2">
            {person.page === null ? null : (
              <Button
                size="sm"
                variant="secondary"
                className="max-sm:min-h-11"
                iconStart={<ExternalLink aria-hidden="true" />}
                asChild
              >
                <Link to={`/anotacoes/${person.page.id}`}>{t('people.overview.openNote')}</Link>
              </Button>
            )}
            <Button
              type="button"
              size="sm"
              variant="secondary"
              className="max-sm:min-h-11"
              onClick={() => {
                setPickerOpen(true);
              }}
            >
              {person.page === null
                ? t('people.overview.pickNote')
                : t('people.overview.changeNote')}
            </Button>
            {person.page === null ? (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="max-sm:min-h-11"
                onClick={createNote}
              >
                {t('people.overview.createNote')}
              </Button>
            ) : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                className="max-sm:min-h-11"
                onClick={() => {
                  applyPage(null);
                }}
              >
                {t('people.overview.unlinkNote')}
              </Button>
            )}
          </div>
        </Card>
      </div>

      <Card padding="md" className="grid gap-3">
        <h2 className="font-display text-lg font-medium text-ink">
          {t('people.overview.interactionsTitle')}
        </h2>
        <dl className="grid gap-2 sm:grid-cols-2">
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('people.overview.lastContact')}</dt>
            <dd className="text-md text-ink">{lastContactLabel(person.lastContactDay, t)}</dd>
          </div>
          <div className="grid gap-0.5">
            <dt className="text-xs text-ink-3 uppercase">{t('people.overview.nextDue')}</dt>
            <dd className="text-md text-ink">
              {person.nextDueDay === null
                ? t('people.person.cadenceOff')
                : overdueLabel(person.nextDueDay, t)}
            </dd>
          </div>
        </dl>
        <p className="text-sm text-ink-3">
          {t('people.overview.counters', {
            interactions: t('people.overview.countInteractions', {
              count: person.counters.interactions,
            }),
            mentions: t('people.overview.countMentions', { count: person.counters.mentions }),
            notes: t('people.overview.countNotes', { count: person.counters.notes }),
            events: t('people.overview.countEvents', { count: person.counters.events }),
            tasks: t('people.overview.countTasks', { count: person.counters.tasks }),
          })}
        </p>
        {person.metWhere === null ? null : (
          <p className="text-md break-words text-pretty text-ink-2">
            <bdi>{person.metWhere}</bdi>
          </p>
        )}
      </Card>

      <div className="grid min-w-0 gap-4 lg:grid-cols-2">
        <Card padding="md" className="grid content-start gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-medium text-ink">
              {t('people.overview.tasksTitle')}
            </h2>
            {person.recentTasks.length === 0 ? null : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setAllTasks((value) => !value);
                }}
              >
                {allTasks ? t('people.overview.showLess') : t('people.overview.viewAll')}
              </Button>
            )}
          </div>
          {(allTasks ? allTaskItems : person.recentTasks).length === 0 ? (
            <p className="text-sm text-ink-3">{t('people.overview.tasksEmpty')}</p>
          ) : (
            <ul className="grid gap-1.5">
              {(allTasks ? allTaskItems : person.recentTasks).map((task) => (
                <li key={task.id} className="min-w-0">
                  <Link
                    to={taskDestination(task)}
                    className="text-sm text-action-ink hover:underline"
                  >
                    <bdi>{task.title}</bdi>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card padding="md" className="grid content-start gap-3">
          <div className="flex items-center justify-between gap-3">
            <h2 className="font-display text-lg font-medium text-ink">
              {t('people.overview.eventsTitle')}
            </h2>
            {person.recentEvents.length === 0 ? null : (
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => {
                  setAllEvents((value) => !value);
                }}
              >
                {allEvents ? t('people.overview.showLess') : t('people.overview.viewAll')}
              </Button>
            )}
          </div>
          {allEvents ? (
            allEventItems.length === 0 ? (
              <p className="text-sm text-ink-3">{t('people.overview.eventsEmpty')}</p>
            ) : (
              <ul className="grid gap-1.5">
                {allEventItems.map((event) => (
                  <li key={event.id} className="grid min-w-0 gap-0.5">
                    <Link
                      to={eventDestination(event)}
                      className="text-sm text-action-ink hover:underline"
                    >
                      <bdi>{event.title}</bdi>
                    </Link>
                    <span className="text-xs text-ink-3">{formatEventWhen(event)}</span>
                  </li>
                ))}
              </ul>
            )
          ) : recentUpcoming.length === 0 && recentPast.length === 0 ? (
            <p className="text-sm text-ink-3">{t('people.overview.eventsEmpty')}</p>
          ) : (
            <div className="grid gap-3">
              {recentUpcoming.length === 0 ? null : (
                <div className="grid gap-1">
                  <p className="text-xs text-ink-3 uppercase">{t('people.overview.upcoming')}</p>
                  <ul className="grid gap-1.5">
                    {recentUpcoming.map((event) => (
                      <li key={event.id} className="grid min-w-0 gap-0.5">
                        <Link
                          to={eventDestination(event)}
                          className="text-sm text-action-ink hover:underline"
                        >
                          <bdi>{event.title}</bdi>
                        </Link>
                        <span className="text-xs text-ink-3">{formatEventWhen(event)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
              {recentPast.length === 0 ? null : (
                <div className="grid gap-1">
                  <p className="text-xs text-ink-3 uppercase">{t('people.overview.past')}</p>
                  <ul className="grid gap-1.5">
                    {recentPast.map((event) => (
                      <li key={event.id} className="grid min-w-0 gap-0.5">
                        <Link
                          to={eventDestination(event)}
                          className="text-sm text-action-ink hover:underline"
                        >
                          <bdi>{event.title}</bdi>
                        </Link>
                        <span className="text-xs text-ink-3">{formatEventWhen(event)}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          )}
        </Card>
      </div>

      {pickerOpen ? (
        <NotePickerDialog
          onOpenChange={setPickerOpen}
          onSelect={(target) => {
            chooseNote(target);
          }}
        />
      ) : null}
    </div>
  );
}
