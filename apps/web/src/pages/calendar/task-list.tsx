import type { TaskSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState } from '@cupula/ui';
import { useId } from 'react';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { TaskItem } from './task-item.tsx';

/**
 * Uma das quatro listas de tarefas (contrato da fase 2, seções 2.4 e 7.5).
 *
 * Lista pura: quem busca e pagina é a tela (`tasks-page.tsx`); aqui só entram os três
 * estados da 7.5 — esqueleto enquanto carrega, `ErrorState` com "tentar de novo" e um
 * vazio curto e próprio ("Nada para hoje", "Nenhuma atrasada") — mais a lista em si.
 */

export interface TaskListProps {
  /** Nome da lista para leitores de tela; também é o título da região. */
  readonly title: string;
  readonly tasks: readonly TaskSummary[];
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRetry: () => void;
  readonly emptyTitle: string;
  readonly emptyDescription: string;
  readonly onCreate: () => void;
  readonly hasMore: boolean;
  readonly loadingMore: boolean;
  readonly onLoadMore: () => void;
  readonly tagNames: ReadonlyMap<string, string>;
  readonly now: number;
  readonly busyId: string | null;
  readonly onToggle: (task: TaskSummary) => void;
  readonly onEdit: (task: TaskSummary) => void;
  readonly onDelete: (task: TaskSummary) => void;
  readonly onMove: (task: TaskSummary, beforeId: string | null) => void;
}

/** Antes de quem a tarefa entra ao subir uma casa: a anterior. */
function beforeIdForUp(tasks: readonly TaskSummary[], index: number): string | null {
  const previous = index > 0 ? tasks[index - 1] : undefined;
  return previous?.id ?? null;
}

/** Ao descer uma casa, entra antes da seguinte da seguinte; `null` vai para o fim. */
function beforeIdForDown(tasks: readonly TaskSummary[], index: number): string | null {
  const afterNext = index + 2 < tasks.length ? tasks[index + 2] : undefined;
  return afterNext?.id ?? null;
}

export function TaskList({
  title,
  tasks,
  loading,
  error,
  onRetry,
  emptyTitle,
  emptyDescription,
  onCreate,
  hasMore,
  loadingMore,
  onLoadMore,
  tagNames,
  now,
  busyId,
  onToggle,
  onEdit,
  onDelete,
  onMove,
}: TaskListProps) {
  const t = useT();
  const headingId = useId();

  return (
    <section aria-labelledby={headingId} aria-busy={loading || undefined} className="grid gap-3">
      <h2 id={headingId} className="sr-only">
        {title}
      </h2>

      {error !== undefined ? (
        <LoadError
          title={t('calendar.tasks.errorTitle')}
          error={error}
          onRetry={onRetry}
          size="sm"
        />
      ) : loading && tasks.length === 0 ? (
        <LoadingRows label={t('calendar.tasks.loading')} rows={4} />
      ) : tasks.length === 0 ? (
        <EmptyState
          size="sm"
          illustration={null}
          title={emptyTitle}
          description={emptyDescription}
          action={
            <Button variant="secondary" onClick={onCreate}>
              {t('calendar.tasks.emptyAction')}
            </Button>
          }
        />
      ) : (
        <>
          <ul className="grid min-w-0 gap-1.5">
            {tasks.map((task, index) => (
              <TaskItem
                key={task.id}
                task={task}
                tagNames={tagNames}
                now={now}
                busy={busyId === task.id}
                canMoveUp={index > 0}
                canMoveDown={index < tasks.length - 1}
                onToggle={onToggle}
                onEdit={onEdit}
                onDelete={onDelete}
                onMoveUp={(item) => {
                  onMove(item, beforeIdForUp(tasks, index));
                }}
                onMoveDown={(item) => {
                  onMove(item, beforeIdForDown(tasks, index));
                }}
              />
            ))}
          </ul>

          {hasMore ? (
            <Button
              variant="secondary"
              size="sm"
              className="justify-self-center"
              loading={loadingMore}
              onClick={onLoadMore}
            >
              {t('calendar.tasks.loadMore')}
            </Button>
          ) : null}
        </>
      )}
    </section>
  );
}
