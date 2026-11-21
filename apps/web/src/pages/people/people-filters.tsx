import type { Circle, LifeArea, PersonCadenceFilter, PersonSort, Tag } from '@cupula/contracts';
import { PEOPLE_SORTS } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Dialog, DialogContent, DialogTitle, Field, Select } from '@cupula/ui';
import { SlidersHorizontal, X } from 'lucide-react';
import { useId, useState } from 'react';

const SORT_LABEL_KEYS = {
  name: 'people.filters.sortName',
  lastContact: 'people.filters.sortLastContact',
  due: 'people.filters.sortDue',
} as const satisfies Record<PersonSort, string>;

export interface PeopleFiltersProps {
  readonly circleId: string;
  readonly tagId: string;
  readonly areaId: string;
  readonly cadence: PersonCadenceFilter | '';
  readonly sort: PersonSort;
  readonly circles: readonly Circle[];
  readonly tags: readonly Tag[];
  readonly areas: readonly LifeArea[];
  readonly active: boolean;
  readonly onCircleChange: (value: string) => void;
  readonly onTagChange: (value: string) => void;
  readonly onAreaChange: (value: string) => void;
  readonly onCadenceChange: (value: PersonCadenceFilter | '') => void;
  readonly onSortChange: (value: PersonSort) => void;
  readonly onClear: () => void;
}

type FieldProps = Omit<PeopleFiltersProps, 'active' | 'onClear'>;

function PeopleFilterFields({
  circleId,
  tagId,
  areaId,
  cadence,
  sort,
  circles,
  tags,
  areas,
  onCircleChange,
  onTagChange,
  onAreaChange,
  onCadenceChange,
  onSortChange,
}: FieldProps) {
  const t = useT();
  const cadenceId = useId();
  const cadenceHelpId = useId();

  return (
    <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
      <Field label={t('people.filters.circle')}>
        <Select
          value={circleId}
          onChange={(event) => {
            onCircleChange(event.target.value);
          }}
        >
          <option value="">{t('people.filters.allCircles')}</option>
          {circles.map((circle) => (
            <option key={circle.id} value={circle.id}>
              {circle.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('people.filters.tag')}>
        <Select
          value={tagId}
          onChange={(event) => {
            onTagChange(event.target.value);
          }}
        >
          <option value="">{t('people.filters.allTags')}</option>
          {tags.map((tag) => (
            <option key={tag.id} value={tag.id}>
              {tag.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('people.filters.area')}>
        <Select
          value={areaId}
          onChange={(event) => {
            onAreaChange(event.target.value);
          }}
        >
          <option value="">{t('people.filters.allAreas')}</option>
          {areas.map((area) => (
            <option key={area.id} value={area.id}>
              {area.name}
            </option>
          ))}
        </Select>
      </Field>

      <Field label={t('people.filters.sort')}>
        <Select
          value={sort}
          onChange={(event) => {
            onSortChange(event.target.value as PersonSort);
          }}
        >
          {PEOPLE_SORTS.map((value) => (
            <option key={value} value={value}>
              {t(SORT_LABEL_KEYS[value])}
            </option>
          ))}
        </Select>
      </Field>

      <div className="grid gap-1 self-start">
        <label
          htmlFor={cadenceId}
          className="inline-flex min-h-11 items-center gap-2 text-md font-medium text-ink"
        >
          <input
            id={cadenceId}
            type="checkbox"
            checked={cadence === 'due'}
            aria-describedby={cadenceHelpId}
            onChange={(event) => {
              onCadenceChange(event.target.checked ? 'due' : '');
            }}
          />
          {t('people.filters.cadence')}
        </label>
        <p id={cadenceHelpId} className="text-sm text-ink-3">
          {t('people.filters.cadenceHelp')}
        </p>
      </div>
    </div>
  );
}

export function PeopleFilters(props: PeopleFiltersProps) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const fields: FieldProps = {
    circleId: props.circleId,
    tagId: props.tagId,
    areaId: props.areaId,
    cadence: props.cadence,
    sort: props.sort,
    circles: props.circles,
    tags: props.tags,
    areas: props.areas,
    onCircleChange: props.onCircleChange,
    onTagChange: props.onTagChange,
    onAreaChange: props.onAreaChange,
    onCadenceChange: props.onCadenceChange,
    onSortChange: props.onSortChange,
  };
  const clear = props.active ? (
    <Button
      type="button"
      variant="secondary"
      className="max-sm:min-h-11"
      iconStart={<X aria-hidden="true" />}
      onClick={props.onClear}
    >
      {t('people.filters.clear')}
    </Button>
  ) : null;

  return (
    <>
      <Button
        type="button"
        variant="secondary"
        className="sm:hidden"
        iconStart={<SlidersHorizontal aria-hidden="true" />}
        onClick={() => {
          setOpen(true);
        }}
      >
        {t('people.filters.open')}
      </Button>

      <form
        aria-label={t('people.filters.label')}
        className="hidden gap-3 rounded-lg border border-line bg-surface p-4 sm:grid"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <PeopleFilterFields {...fields} />
        {clear === null ? null : <div>{clear}</div>}
      </form>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          size="md"
          closeLabel={t('common.close')}
          className="max-sm:max-w-none max-sm:self-end max-sm:rounded-b-none"
        >
          <DialogTitle>{t('people.filters.label')}</DialogTitle>
          <form
            aria-label={t('people.filters.label')}
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
            }}
          >
            <PeopleFilterFields {...fields} />
            <div className="flex flex-wrap justify-end gap-2">
              {clear}
              <Button
                type="button"
                onClick={() => {
                  setOpen(false);
                }}
              >
                {t('people.filters.showResults')}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </>
  );
}
