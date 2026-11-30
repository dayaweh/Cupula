import type { Focus, TaskSummary } from '@cupula/contracts';
import { LIMITS } from '@cupula/contracts';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Input } from '@cupula/ui';
import { Check, Plus, Search, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import { useTasks } from '../../api/agenda-hooks.ts';

export interface StepFocusProps {
  readonly weekEnd: string;
  readonly focusLeft: readonly Focus[];
  readonly keep: Readonly<Record<string, boolean>>;
  readonly picked: readonly string[];
  readonly onKeepChange: (taskId: string, keep: boolean) => void;
  readonly onKeepAll: () => void;
  readonly onPick: (taskId: string, picked: boolean) => void;
}

function openTasks(items: readonly TaskSummary[], query: string): TaskSummary[] {
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  return items
    .filter((item) => item.status === 'open' && item.parentId === null)
    .filter((item) => needle === '' || item.title.toLocaleLowerCase('pt-BR').includes(needle))
    .slice(0, 8);
}

export function StepFocus({
  weekEnd,
  focusLeft,
  keep,
  picked,
  onKeepChange,
  onKeepAll,
  onPick,
}: StepFocusProps) {
  const t = useT();
  const [query, setQuery] = useState('');
  const tasks = useTasks({ view: 'all', limit: 100 });
  const flat = tasks.data?.pages.flatMap((page) => page.items) ?? [];
  const leftIds = new Set(focusLeft.map((item) => item.id));
  const results = openTasks(flat, query).filter((item) => !leftIds.has(item.id));
  const { hasNextPage, isFetchingNextPage, fetchNextPage } = tasks;

  useEffect(() => {
    if (query.trim() === '' || results.length >= 8) return;
    if (!hasNextPage || isFetchingNextPage) return;
    void fetchNextPage();
  }, [query, results.length, hasNextPage, isFetchingNextPage, fetchNextPage]);

  const selected = flat.filter((item) => picked.includes(item.id));
  const chosen = focusLeft.filter((item) => keep[item.id] !== false).length + picked.length;

  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="grid content-start gap-2">
        <h3 className="text-sm font-semibold text-ink">{t('review.step5.left')}</h3>
        {focusLeft.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step5.leftEmpty')}</p>
        ) : (
          <>
            <p className="text-xs text-ink-3">
              {t(
                focusLeft.length === 1 ? 'review.step5.leftCount' : 'review.step5.leftCountPlural',
                { count: focusLeft.length },
              )}
            </p>
            <ul className="grid gap-2">
              {focusLeft.map((task) => {
                const kept = keep[task.id] !== false;
                return (
                  <li key={task.id} className="grid gap-1.5 rounded-lg border border-line p-2.5">
                    <span className="min-w-0 truncate text-sm text-ink">{task.title}</span>
                    <div
                      role="group"
                      aria-label={t('review.step5.group', { title: task.title })}
                      className="flex gap-1.5"
                    >
                      <Button
                        type="button"
                        size="sm"
                        variant={kept ? 'primary' : 'secondary'}
                        aria-pressed={kept}
                        onClick={() => {
                          onKeepChange(task.id, true);
                        }}
                      >
                        {t('review.step5.keep')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant={kept ? 'secondary' : 'primary'}
                        aria-pressed={!kept}
                        onClick={() => {
                          onKeepChange(task.id, false);
                        }}
                      >
                        {t('review.step5.drop')}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ul>
            <Button
              type="button"
              variant="secondary"
              size="sm"
              className="justify-self-start"
              onClick={onKeepAll}
            >
              {t('review.step5.keepAll')}
            </Button>
          </>
        )}
      </section>

      <section className="grid content-start gap-2">
        <h3 className="text-sm font-semibold text-ink">{t('review.step5.new')}</h3>
        <p className="text-xs text-ink-3">{t('review.step5.newNote')}</p>
        <label className="relative grid">
          <span className="sr-only">{t('review.step5.search')}</span>
          <Search
            aria-hidden="true"
            className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-ink-3"
          />
          <Input
            value={query}
            placeholder={t('review.step5.search')}
            className="pl-8"
            onChange={(event) => {
              setQuery(event.target.value);
            }}
          />
        </label>

        {results.length === 0 ? (
          <p className="text-sm text-ink-3">{t('review.step5.searchEmpty')}</p>
        ) : (
          <ul className="grid gap-1">
            {results.map((task) => {
              const already = picked.includes(task.id);
              return (
                <li key={task.id} className="flex items-center gap-2 text-sm">
                  <span className="min-w-0 flex-1 truncate text-ink">{task.title}</span>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    aria-label={
                      already
                        ? t('review.step5.inFocus', { title: task.title })
                        : t('review.step5.add', { title: task.title })
                    }
                    aria-pressed={already}
                    onClick={() => {
                      onPick(task.id, !already);
                    }}
                  >
                    {already ? <Check aria-hidden="true" /> : <Plus aria-hidden="true" />}
                  </Button>
                </li>
              );
            })}
          </ul>
        )}

        {selected.length === 0 ? null : (
          <div
            aria-label={t('review.step5.selected', { day: weekEnd })}
            className="flex flex-wrap gap-1.5"
          >
            {selected.map((task) => (
              <Badge key={task.id} tone="action" size="md">
                {task.title}
                <button
                  type="button"
                  aria-label={t('review.step5.remove', { title: task.title })}
                  onClick={() => {
                    onPick(task.id, false);
                  }}
                >
                  <X aria-hidden="true" />
                </button>
              </Badge>
            ))}
          </div>
        )}

        {chosen > 5 ? (
          <p
            role="status"
            className="rounded-lg bg-warning-soft px-3 py-2 text-xs text-warning-ink"
          >
            {t('review.step5.warning', { count: chosen })}
          </p>
        ) : (
          <p className="text-2xs text-ink-3">
            {formatNumber(chosen)} de {formatNumber(LIMITS.focusPerWeek)}
          </p>
        )}
      </section>
    </div>
  );
}
