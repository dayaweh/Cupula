import type { ProjectCard, TaskCreateInput } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Field, Input, Select } from '@cupula/ui';
import { Plus } from 'lucide-react';
import { useState } from 'react';

/**
 * Criação inline da visão "Tarefas" (contrato da fase 6, seções 2.10 e 7.6).
 *
 * O título entra sem sair da tela; o projeto escolhido decide o grupo (vazio = "Avulsas").
 * A criação passa por `POST /tasks` com `projectId`, então a tarefa nasce na mesma lista
 * que "Hoje" e o calendário já conhecem (2.4).
 */

export interface TasksQuickAddProps {
  readonly projects: readonly ProjectCard[];
  readonly pending: boolean;
  readonly onCreate: (input: TaskCreateInput) => Promise<unknown>;
}

export function TasksQuickAdd({ projects, pending, onCreate }: TasksQuickAddProps) {
  const t = useT();
  const [title, setTitle] = useState('');
  const [projectId, setProjectId] = useState('');

  const submit = async () => {
    const trimmed = title.trim();
    if (trimmed.length === 0) return;
    await onCreate({
      title: trimmed,
      ...(projectId === '' ? {} : { projectId }),
    });
    setTitle('');
  };

  return (
    <form
      aria-label={t('projetos.tasksPage.quickTitle')}
      className="grid gap-3 rounded-lg border border-line bg-surface-2 p-4 sm:grid-cols-[minmax(0,1fr)_minmax(0,14rem)_auto] sm:items-end"
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <Field label={t('projetos.tasksPage.quickTitle')}>
        <Input
          value={title}
          placeholder={t('projetos.tasksPage.quickPlaceholder')}
          disabled={pending}
          onChange={(event) => {
            setTitle(event.target.value);
          }}
        />
      </Field>
      <Field label={t('projetos.tasksPage.quickProject')}>
        <Select
          value={projectId}
          disabled={pending}
          onChange={(event) => {
            setProjectId(event.target.value);
          }}
        >
          <option value="">{t('projetos.tasksPage.avulsas')}</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}
            </option>
          ))}
        </Select>
      </Field>
      <Button
        type="submit"
        className="max-sm:min-h-11"
        loading={pending}
        disabled={title.trim().length === 0}
        iconStart={<Plus aria-hidden="true" />}
      >
        {t('projetos.tasksPage.quickAdd')}
      </Button>
    </form>
  );
}
