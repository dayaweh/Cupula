import type { ProjectDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, Input, useToast } from '@cupula/ui';
import { useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useUpdateProject } from '../../api/projects-hooks.ts';

export interface DetailManualProgressProps {
  readonly project: ProjectDetail;
  readonly canEdit: boolean;
}

export function DetailManualProgress({ project, canEdit }: DetailManualProgressProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const update = useUpdateProject();
  const [value, setValue] = useState(String(project.progress.percent));

  if (project.progress.mode === 'tasks') return null;

  const percentText = t('projetos.detail.progressPercent', { percent: project.progress.percent });
  if (!canEdit) {
    return <p className="text-md text-ink tabular-nums">{percentText}</p>;
  }

  const parsed = Number(value);
  const valid = Number.isInteger(parsed) && parsed >= 0 && parsed <= 100;

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!valid) return;
    update.mutate(
      { id: project.id, input: { baseRevision: project.revision, manualProgress: parsed } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('projetos.detail.manualSaved') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.manualFailed'));
        },
      },
    );
  };

  return (
    <section aria-labelledby="projeto-progresso-manual" className="grid max-w-sm gap-2">
      <h3 id="projeto-progresso-manual" className="text-md font-medium text-ink">
        {t('projetos.detail.manualTitle')}
      </h3>
      <p className="text-sm text-ink-2">{t('projetos.detail.manualDescription')}</p>
      <form noValidate onSubmit={submit} className="flex flex-wrap items-end gap-2">
        <Field label={t('projetos.detail.manualLabel')} hint={t('projetos.detail.manualRange')}>
          <Input
            type="number"
            inputMode="numeric"
            min={0}
            max={100}
            step={1}
            value={value}
            className="w-24 tabular-nums"
            onChange={(event) => {
              setValue(event.target.value);
            }}
          />
        </Field>
        <Button type="submit" loading={update.isPending} disabled={!valid}>
          {t('projetos.detail.manualSave')}
        </Button>
      </form>
    </section>
  );
}
