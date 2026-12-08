import {
  isActivityEntityType,
  type ActivityEntityType,
  type ActivityEntry,
} from '@cupula/contracts';
import { formatDateLong, formatRelativeDate, formatTime, type MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState, PageHeader, useToast } from '@cupula/ui';
import {
  CircleDot,
  History,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Undo2,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import { isApiError } from '../api/client.ts';
import { useErrorToast } from '../api/feedback.ts';
import { useAiClients } from '../api/ai-hooks.ts';
import { useActivity, useUndoActivity } from '../api/hooks.ts';
import { useDocumentTitle } from '../shell/document-title.ts';
import { LoadError, LoadingRows } from './query-state.tsx';

const ACTOR_LABELS = {
  user: 'activity.actors.user',
  agent: 'activity.actors.agent',
  mcp: 'activity.actors.mcp',
  system: 'activity.actors.system',
  sync: 'activity.actors.sync',
} as const satisfies Record<ActivityEntry['actorType'], MessageKey>;

const ACTION_LABELS = {
  create: 'activity.actions.create',
  update: 'activity.actions.update',
  delete: 'activity.actions.delete',
  restore: 'activity.actions.restore',
  custom: 'activity.actions.custom',
} as const satisfies Record<ActivityEntry['action'], MessageKey>;

const ACTION_ICONS = {
  create: Plus,
  update: Pencil,
  delete: Trash2,
  restore: RotateCcw,
  custom: CircleDot,
} as const satisfies Record<ActivityEntry['action'], LucideIcon>;

const ENTITY_LABELS = {
  tag: 'activity.entities.tag',
  tagging: 'activity.entities.tagging',
  life_area: 'activity.entities.lifeArea',
  life_area_order: 'activity.entities.lifeAreaOrder',
  life_area_delete: 'activity.entities.lifeAreaDelete',
  reminder: 'activity.entities.reminder',
  link: 'activity.entities.link',
  file: 'activity.entities.file',
  notification: 'activity.entities.notification',
  session: 'activity.entities.session',
  settings: 'activity.entities.settings',
  backup: 'activity.entities.backup',
  export: 'activity.entities.export',
  vault: 'activity.entities.vault',
  page: 'activity.entities.page',
  page_move: 'activity.entities.pageMove',
  page_trash: 'activity.entities.pageTrash',
  note_template: 'activity.entities.noteTemplate',
  event: 'activity.entities.event',
  event_series: 'activity.entities.eventSeries',
  event_occurrence: 'activity.entities.eventOccurrence',
  event_delete: 'activity.entities.eventDelete',
  task: 'activity.entities.task',
  task_move: 'activity.entities.taskMove',
  task_delete: 'activity.entities.taskDelete',
  routine: 'activity.entities.routine',
  calendar: 'activity.entities.calendar',
  calendar_order: 'activity.entities.calendarOrder',
  calendar_account: 'activity.entities.calendarAccount',
  calendar_account_calendar: 'activity.entities.calendarAccountCalendar',
  calendar_mirror_series: 'activity.entities.calendarMirrorSeries',
  habit: 'activity.entities.habit',
  habit_log: 'activity.entities.habitLog',
  habit_order: 'activity.entities.habitOrder',
  goal: 'activity.entities.goal',
  goal_checkin: 'activity.entities.goalCheckin',
  goal_milestone: 'activity.entities.goalMilestone',
  goal_order: 'activity.entities.goalOrder',
  goal_convert: 'activity.entities.goalConvert',
  goal_delete: 'activity.entities.goalDelete',
  life_wheel_month: 'activity.entities.lifeWheelMonth',
  life_wheel_score: 'activity.entities.lifeWheelScore',
  finance_account: 'finance.activity.account',
  finance_account_order: 'finance.activity.accountOrder',
  finance_category: 'finance.activity.category',
  finance_category_delete: 'finance.activity.categoryDelete',
  finance_category_order: 'finance.activity.categoryOrder',
  finance_transaction: 'finance.activity.transaction',
  finance_transaction_edit: 'finance.activity.transaction',
  finance_recurrence: 'finance.activity.recurrence',
  finance_budget: 'finance.activity.budget',
  finance_import_batch: 'finance.activity.importBatch',
  finance_import_batch_edit: 'finance.activity.importBatch',
  cupola: 'projetos.activity.cupola',
  cupola_member: 'projetos.activity.cupolaMember',
  project: 'projetos.activity.project',
  project_status: 'projetos.activity.projectStatus',
  project_milestone: 'projetos.activity.projectMilestone',
  project_member_area: 'projetos.activity.projectMemberArea',
  project_delete: 'projetos.activity.projectDelete',
  project_status_delete: 'projetos.activity.projectStatusDelete',
  project_milestone_delete: 'projetos.activity.projectMilestoneDelete',
  project_status_order: 'projetos.activity.projectStatusOrder',
  project_note: 'projetos.activity.projectNote',
  project_area: 'projetos.activity.projectArea',
  cupola_delete: 'projetos.activity.cupolaDelete',
  cupola_member_remove: 'projetos.activity.cupolaMemberRemove',
  person_delete: 'people.activity.personDelete',
  person_circles: 'people.activity.personCircles',
  person_contact: 'people.activity.personContact',
  person_cadence: 'people.activity.personCadence',
  person_interaction_delete: 'people.activity.personInteractionDelete',
  person_date_delete: 'people.activity.personDateDelete',
  person_photo: 'people.activity.personPhoto',
  circle_delete: 'people.activity.circleDelete',
  person_import: 'people.activity.personImport',
  person_import_undo: 'people.activity.personImportUndo',
  person_import_batch: 'people.activity.personImportBatch',
  travel_trip: 'travel.activity.trip',
  travel_trip_edit: 'travel.activity.tripEdit',
  travel_trip_delete: 'travel.activity.tripDelete',
  travel_itinerary_move: 'travel.activity.itineraryMove',
  travel_itinerary_item: 'travel.activity.itineraryItem',
  travel_reservation: 'travel.activity.reservation',
  travel_reservation_delete: 'travel.activity.reservationDelete',
  travel_reservation_paid: 'travel.activity.reservationPaid',
  travel_reservation_file: 'travel.activity.reservationFile',
  travel_expense: 'travel.activity.expense',
  travel_expense_delete: 'travel.activity.expenseDelete',
  travel_budget: 'travel.activity.budget',
  travel_budget_plan: 'travel.activity.budgetPlan',
  travel_rate_manual: 'travel.activity.rateManual',
  travel_checklist: 'travel.activity.checklist',
  travel_checklist_apply: 'travel.activity.checklistApply',
  travel_checklist_template: 'travel.activity.checklistTemplate',
  travel_checklist_item_task: 'travel.activity.checklistItemTask',
  travel_photo: 'travel.activity.photo',
  travel_cover: 'travel.activity.cover',
  travel_place: 'travel.activity.place',
  travel_place_delete: 'travel.activity.placeDelete',
  travel_companion: 'travel.activity.companion',
  dream: 'activity.dream.entity',
  dream_edit: 'activity.dream.edit',
  dream_delete: 'activity.dream.delete',
  dream_realize: 'activity.dream.realize',
  dream_unrealize: 'activity.dream.unrealize',
  dream_transform: 'activity.dream.transform',
  dream_link: 'activity.dream.link',
  dream_copy: 'activity.dream.copy',
  dream_board: 'activity.dream.board',
  dream_board_edit: 'activity.dream.boardEdit',
  dream_board_delete: 'activity.dream.boardDelete',
  dream_board_main: 'activity.dream.boardMain',
  dream_board_item: 'activity.dream.boardItem',
  dream_board_item_delete: 'activity.dream.boardItemDelete',
  dream_board_layout: 'activity.dream.boardLayout',
  dream_board_mosaic: 'activity.dream.boardMosaic',
  journal_open: 'activity.entities.journalOpen',
  journal_star: 'activity.entities.journalStar',
  review_complete: 'activity.entities.reviewComplete',
  review_skip: 'activity.entities.reviewSkip',
  task_focus: 'activity.entities.taskFocus',
  task_unfocus: 'activity.entities.taskUnfocus',
} as const satisfies Record<ActivityEntityType, MessageKey>;

function actorLabel(
  entry: ActivityEntry,
  clientNames: ReadonlyMap<string, string> | null,
  t: ReturnType<typeof useT>,
): string {
  if (entry.actorType !== 'mcp') return t(ACTOR_LABELS[entry.actorType]);
  if (clientNames === null) return t(ACTOR_LABELS.mcp);
  const name = entry.actorId === null ? undefined : clientNames.get(entry.actorId);
  return name === undefined
    ? t('activity.actors.mcpRemoved')
    : t('activity.actors.mcpClient', { name });
}

function ActivityRow({
  entry,
  now,
  clientNames,
}: {
  entry: ActivityEntry;
  now: number;
  clientNames: ReadonlyMap<string, string> | null;
}) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const undo = useUndoActivity();
  const Icon = ACTION_ICONS[entry.action];
  const entityKey = isActivityEntityType(entry.entityType) ? ENTITY_LABELS[entry.entityType] : null;
  const canUndo = entry.undoable && entry.undoneAt === null;

  return (
    <li className="flex flex-wrap items-center gap-x-4 gap-y-2 px-card py-3.5">
      <span className="grid size-8 shrink-0 place-items-center rounded-full bg-surface-3 text-ink-2">
        <Icon aria-hidden="true" className="size-4" />
      </span>
      <div className="grid min-w-0 flex-1 basis-48 gap-0.5">
        <p className="text-base text-ink">{entry.summary}</p>
        <p className="flex flex-wrap items-center gap-x-1.5 text-sm text-ink-3">
          <span>{actorLabel(entry, clientNames, t)}</span>
          <span aria-hidden="true">·</span>
          <span>{t(ACTION_LABELS[entry.action])}</span>
          <span aria-hidden="true">·</span>
          <span>{entityKey ? t(entityKey) : entry.entityType}</span>
        </p>
      </div>
      <div className="ml-auto flex shrink-0 items-center gap-3 max-sm:w-full max-sm:justify-between max-sm:pl-12">
        <time
          dateTime={new Date(entry.createdAt).toISOString()}
          title={t('common.dateAtTime', {
            date: formatDateLong(entry.createdAt, { weekday: true }),
            time: formatTime(entry.createdAt),
          })}
          className="text-sm text-ink-3 tabular-nums"
        >
          {t('common.dateAtTime', {
            date: formatRelativeDate(entry.createdAt, now),
            time: formatTime(entry.createdAt),
          })}
        </time>
        {entry.undoneAt !== null ? (
          <Badge tone="outline">{t('activity.undone')}</Badge>
        ) : canUndo ? (
          <Button
            variant="secondary"
            size="sm"
            loading={undo.isPending}
            iconStart={<Undo2 aria-hidden="true" />}
            aria-label={t('activity.undoOf', { summary: entry.summary })}
            onClick={() => {
              undo.mutate(entry.id, {
                onSuccess: () => {
                  toast({
                    tone: 'success',
                    title: t('activity.undoDone'),
                    description: entry.summary,
                  });
                },
                onError: (error) => {
                  if (isApiError(error) && error.code === 'conflict') {
                    toast({ tone: 'danger', title: t('activity.undoConflict') });
                    return;
                  }
                  notifyError(error, t('activity.undoFailed'));
                },
              });
            }}
          >
            {t('activity.undo')}
          </Button>
        ) : null}
      </div>
    </li>
  );
}

export function ActivityPage() {
  const t = useT();
  useDocumentTitle(t('nav.activity'));
  const activity = useActivity();
  const [now] = useState(() => Date.now());
  const entries = activity.data?.pages.flatMap((page) => page.items) ?? [];
  const clients = useAiClients();
  const clientNames = clients.data
    ? new Map(clients.data.items.map((client) => [client.id, client.name]))
    : null;

  return (
    <>
      <PageHeader
        title={t('nav.activity')}
        description={t('activity.description')}
        icon={<History aria-hidden="true" />}
      />
      {activity.isPending ? (
        <Card>
          <LoadingRows label={t('activity.loading')} rows={6} />
        </Card>
      ) : activity.isError ? (
        <LoadError
          title={t('activity.errorTitle')}
          error={activity.error}
          onRetry={() => {
            void activity.refetch();
          }}
        />
      ) : entries.length === 0 ? (
        <EmptyState
          size="lg"
          title={t('activity.emptyTitle')}
          description={t('activity.emptyDescription')}
        />
      ) : (
        <div className="grid max-w-4xl gap-5">
          <Card padding="none">
            <ol className="divide-y divide-line">
              {entries.map((entry) => (
                <ActivityRow key={entry.id} entry={entry} now={now} clientNames={clientNames} />
              ))}
            </ol>
          </Card>
          {activity.hasNextPage ? (
            <Button
              variant="secondary"
              className="justify-self-center"
              loading={activity.isFetchingNextPage}
              onClick={() => {
                void activity.fetchNextPage();
              }}
            >
              {t('activity.loadMore')}
            </Button>
          ) : null}
        </div>
      )}
    </>
  );
}
