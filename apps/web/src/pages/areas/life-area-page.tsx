import type { LifeAreaPanel } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, EmptyState, PageHeader, Progress } from '@cupula/ui';
import { ArrowLeft, CalendarCheck, Target } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router';
import { isApiError } from '../../api/client.ts';
import { useLifeAreaPanel } from '../../api/life-area-panel-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { monthLabel } from '../goals/life-wheel-months.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

const WHEEL_PATH = '/metas/roda-da-vida';

const DREAM_STATUS_LABELS = {
  dreaming: 'dreams.status.dreaming',
  on_the_way: 'dreams.status.onTheWay',
  realized: 'dreams.status.realized',
} as const satisfies Record<LifeAreaPanel['dreams'][number]['status'], MessageKey>;

function shortDay(day: string): string {
  const [, month, date] = day.split('-');
  return `${date ?? '01'}/${month ?? '01'}`;
}

function Section({
  title,
  hint,
  empty,
  children,
}: {
  title: string;
  hint?: string;
  empty: string;
  children: ReactNode;
}) {
  return (
    <Card role="region" aria-label={title} className="min-w-0">
      <div className="grid gap-0.5">
        <h2 className="font-display text-lg font-medium text-ink">{title}</h2>
        {hint === undefined ? null : <p className="text-sm text-ink-3">{hint}</p>}
      </div>
      <div className="mt-3">
        {children === null ? <p className="text-sm text-ink-3">{empty}</p> : children}
      </div>
    </Card>
  );
}

function List({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="grid grid-cols-1 gap-2 text-base">
      {children}
    </ul>
  );
}

function PanelBody({
  panel,
  monthOf,
}: {
  panel: LifeAreaPanel;
  monthOf: (month: string) => string;
}) {
  const t = useT();
  return (
    <div className="grid min-w-0 gap-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Section title={t('areaPanel.projects.title')} empty={t('areaPanel.projects.empty')}>
          {panel.projects.length === 0 ? null : (
            <List label={t('areaPanel.projects.title')}>
              {panel.projects.map((project) => (
                <li key={project.id} className="grid gap-1.5">
                  <div className="flex items-center justify-between gap-3">
                    <Link
                      to={`/projetos/${project.id}`}
                      className="min-w-0 truncate text-ink hover:underline"
                    >
                      {project.name}
                    </Link>
                    <span className="shrink-0 text-sm text-ink-3">
                      {t('areaPanel.projects.item', {
                        status: project.status,
                        percent: project.percent,
                      })}
                    </span>
                  </div>
                  <Progress value={project.percent} label={project.name} size="sm" />
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section
          title={t('areaPanel.tasks.title')}
          hint={t('areaPanel.tasks.done30', {
            count: panel.tasks.doneLast30,
          })}
          empty={t('areaPanel.tasks.empty')}
        >
          {panel.tasks.items.length === 0 ? null : (
            <List label={t('areaPanel.tasks.title')}>
              {panel.tasks.items.map((task) => (
                <li key={task.id} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-ink">{task.title}</span>
                  <span className="shrink-0 text-sm text-ink-3 tabular-nums">
                    {task.dueDate === null ? '' : shortDay(task.dueDate)}
                  </span>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title={t('areaPanel.goals.title')} empty={t('areaPanel.goals.empty')}>
          {panel.goals.length === 0 ? null : (
            <List label={t('areaPanel.goals.title')}>
              {panel.goals.map((goal) => (
                <li key={goal.id} className="flex items-center gap-2">
                  <Target aria-hidden="true" className="size-4 shrink-0 text-action" />
                  <span className="min-w-0 flex-1 truncate text-ink">{goal.title}</span>
                  <span className="text-sm text-ink-3 tabular-nums">
                    {formatNumber(goal.percent, { maximumFractionDigits: 0 })}%
                  </span>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title={t('areaPanel.habits.title')} empty={t('areaPanel.habits.empty')}>
          {panel.habits.length === 0 ? null : (
            <List label={t('areaPanel.habits.title')}>
              {panel.habits.map((habit) => (
                <li key={habit.id} className="flex items-center gap-2">
                  <span aria-hidden="true">{habit.icon ?? '•'}</span>
                  <span className="min-w-0 flex-1 truncate text-ink">{habit.title}</span>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title={t('areaPanel.dreams.title')} empty={t('areaPanel.dreams.empty')}>
          {panel.dreams.length === 0 ? null : (
            <List label={t('areaPanel.dreams.title')}>
              {panel.dreams.map((dream) => (
                <li key={dream.id} className="flex items-center gap-2">
                  <Link
                    to={`/sonhos/sonho/${dream.id}`}
                    className="min-w-0 flex-1 truncate text-ink hover:underline"
                  >
                    {dream.title}
                  </Link>
                  <Badge size="sm" tone="outline">
                    {t(DREAM_STATUS_LABELS[dream.status])}
                  </Badge>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title={t('areaPanel.trips.title')} empty={t('areaPanel.trips.empty')}>
          {panel.trips.length === 0 ? null : (
            <List label={t('areaPanel.trips.title')}>
              {panel.trips.map((trip) => (
                <li key={trip.id}>
                  <Link to={`/viagens/${trip.id}`} className="text-ink hover:underline">
                    {trip.name}
                  </Link>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section title={t('areaPanel.people.title')} empty={t('areaPanel.people.empty')}>
          {panel.people.length === 0 ? null : (
            <List label={t('areaPanel.people.title')}>
              {panel.people.map((person) => (
                <li key={person.id}>
                  <Link to={`/pessoas/${person.id}`} className="text-ink hover:underline">
                    {person.name}
                  </Link>
                </li>
              ))}
            </List>
          )}
        </Section>

        <Section
          title={t('areaPanel.notes.title')}
          hint={t('areaPanel.notes.hint')}
          empty={t('areaPanel.notes.empty')}
        >
          {panel.notes.length === 0 ? null : (
            <List label={t('areaPanel.notes.title')}>
              {panel.notes.map((note) => (
                <li key={note.id}>
                  <Link to={`/anotacoes/${note.id}`} className="text-ink hover:underline">
                    {note.title}
                  </Link>
                </li>
              ))}
            </List>
          )}
        </Section>
      </div>

      <Section
        title={t('areaPanel.wheel.title')}
        hint={t('areaPanel.wheel.hint')}
        empty={t('areaPanel.wheel.empty')}
      >
        {panel.wheel.length === 0 ? null : (
          <List label={t('areaPanel.wheel.title')}>
            {panel.wheel.map((entry) => (
              <li key={entry.month} className="flex items-center gap-3">
                <CalendarCheck aria-hidden="true" className="size-4 shrink-0 text-ink-3" />
                <span className="min-w-0 flex-1 text-ink-2">{monthOf(entry.month)}</span>
                <span className="text-ink tabular-nums">{entry.score}</span>
              </li>
            ))}
          </List>
        )}
      </Section>
    </div>
  );
}

export function LifeAreaPage() {
  const t = useT();
  const params = useParams();
  const id = params.id ?? '';
  const panel = useLifeAreaPanel(id);
  useDocumentTitle(t('areaPanel.title'));
  const monthOf = (month: string): string => monthLabel(month, t);

  if (panel.isPending) {
    return <LoadingRows label={t('areaPanel.loading')} rows={5} />;
  }

  if (panel.isError) {
    if (isApiError(panel.error) && panel.error.code === 'not_found') {
      return (
        <Card className="grid gap-4">
          <EmptyState
            title={t('areaPanel.notFoundTitle')}
            description={t('areaPanel.notFoundDescription')}
            action={
              <Button asChild variant="secondary">
                <Link to={WHEEL_PATH}>
                  <ArrowLeft aria-hidden="true" />
                  {t('areaPanel.backToWheel')}
                </Link>
              </Button>
            }
          />
        </Card>
      );
    }
    return (
      <LoadError
        title={t('areaPanel.errorTitle')}
        error={panel.error}
        onRetry={() => {
          void panel.refetch();
        }}
      />
    );
  }

  const data = panel.data;
  return (
    <div className="grid min-w-0 gap-6">
      <PageHeader
        title={data.area.name}
        description={t('areaPanel.description')}
        icon={<Target aria-hidden="true" />}
        actions={
          <Button asChild>
            <Link to={`${WHEEL_PATH}?area=${encodeURIComponent(data.area.id)}`}>
              {t('areaPanel.evaluate')}
            </Link>
          </Button>
        }
      />
      <PanelBody panel={data} monthOf={monthOf} />
    </div>
  );
}
