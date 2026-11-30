import type { LifeArea, ProjectCard, ProjectDueFilter, ProjectStatusKind } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Checkbox, Field, Select } from '@cupula/ui';
import { Search, X } from 'lucide-react';
import { KIND_OPTIONS, kindPluralLabel } from './project-format.ts';

export type StatusKindFilter = ProjectStatusKind | '';
export type DueFilter = ProjectDueFilter | '';

const DUE_OPTIONS = [
  ['overdue', 'projetos.tasksPage.dueOverdue'],
  ['week', 'projetos.tasksPage.dueWeek'],
  ['month', 'projetos.tasksPage.dueMonth'],
  ['none', 'projetos.tasksPage.dueNone'],
] as const;

export interface TasksFiltersProps {
  readonly statusKind: StatusKindFilter;
  readonly areaId: string;
  readonly due: DueFilter;
  readonly projectId: string;
  readonly focus: boolean;
  readonly areas: readonly LifeArea[];
  readonly projects: readonly ProjectCard[];
  readonly count: number;
  readonly onStatusKindChange: (value: StatusKindFilter) => void;
  readonly onAreaChange: (value: string) => void;
  readonly onDueChange: (value: DueFilter) => void;
  readonly onProjectChange: (value: string) => void;
  readonly onFocusChange: (value: boolean) => void;
  readonly onClear: () => void;
}

export function TasksFilters({
  statusKind,
  areaId,
  due,
  projectId,
  focus,
  areas,
  projects,
  count,
  onStatusKindChange,
  onAreaChange,
  onDueChange,
  onProjectChange,
  onFocusChange,
  onClear,
}: TasksFiltersProps) {
  const t = useT();
  const active = statusKind !== '' || areaId !== '' || due !== '' || projectId !== '' || focus;

  return (
    <form
      aria-label={t('projetos.tasksPage.filters')}
      className="grid gap-3 rounded-lg border border-line bg-surface p-4 sm:grid-cols-2 lg:grid-cols-4"
      onSubmit={(event) => {
        event.preventDefault();
      }}
    >
      <Field label={t('projetos.tasksPage.status')}>
        <Select
          value={statusKind}
          onChange={(event) => {
            onStatusKindChange(event.target.value as StatusKindFilter);
          }}
        >
          <option value="">{t('projetos.tasksPage.allStatuses')}</option>
          {KIND_OPTIONS.map((kind) => (
            <option key={kind} value={kind}>
              {kindPluralLabel(t, kind)}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('projetos.tasksPage.area')}>
        <Select
          value={areaId}
          onChange={(event) => {
            onAreaChange(event.target.value);
          }}
        >
          <option value="">{t('projetos.tasksPage.allAreas')}</option>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('projetos.tasksPage.due')}>
        <Select
          value={due}
          onChange={(event) => {
            onDueChange(event.target.value as DueFilter);
          }}
        >
          <option value="">{t('projetos.tasksPage.allDue')}</option>
          {DUE_OPTIONS.map(([value, key]) => (
            <option key={value} value={value}>
              {t(key)}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('projetos.tasksPage.project')}>
        <Select
          value={projectId}
          onChange={(event) => {
            onProjectChange(event.target.value);
          }}
        >
          <option value="">{t('projetos.tasksPage.allProjects')}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
      </Field>

      <div className="flex flex-wrap items-center gap-2 sm:col-span-2 lg:col-span-4">
        <label className="inline-flex items-center gap-2 text-sm text-ink-2">
          <Checkbox
            checked={focus}
            aria-label={t('focus.filter')}
            onCheckedChange={(value) => {
              onFocusChange(value === true);
            }}
          />
          {t('focus.filter')}
        </label>
        <p className="inline-flex items-center gap-1 text-sm text-ink-3" aria-live="polite">
          <Search aria-hidden="true" className="size-3.5" />
          {t('projetos.tasksPage.count', { count })}
        </p>
        {active ? (
          <Button
            type="button"
            variant="secondary"
            className="max-sm:min-h-11"
            iconStart={<X aria-hidden="true" />}
            onClick={onClear}
          >
            {t('projetos.tasksPage.clear')}
          </Button>
        ) : null}
      </div>
    </form>
  );
}
