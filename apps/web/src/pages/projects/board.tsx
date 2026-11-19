import type { ProjectBoard, ProjectCard } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState } from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { Settings2, Plus } from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLifeAreas } from '../../api/hooks.ts';
import { projectsKeys, useProjectBoard, useProjectStatuses } from '../../api/projects-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { CupolasLink, ProjectsChrome } from './page-chrome.tsx';
import { ProjectCardItem } from './project-card.tsx';
import { ProjectCardMenu } from './project-card-menu.tsx';
import { ProjectDialog } from './project-dialog.tsx';
import { kindLabel } from './project-format.ts';
import { useMoveProject } from './project-move.ts';
import { NEW_PROJECT_SHORTCUT, useNewProjectShortcut } from './project-shortcut.ts';
import { StatusEditorDialog } from './status-dialog.tsx';

/**
 * Quadro de Projetos (contrato da fase 6, seções 2.3, 2.5, 7.2 e 7.10).
 *
 * Uma coluna por status na ordem de `position`, sem os de tipo `cancelled` (esses vão para o
 * arquivo). O card lê `progress`, `isOverdue`, `tasksOpen` e `lifeAreaId` do servidor: a tela
 * não soma tarefas. Em 360 px o quadro rola na horizontal; a lista é o modo recomendado.
 *
 * O seletor de cúpula fica na URL (`?cupula=`) e a visão é a rota (`/projetos`,
 * `/projetos/lista`, `/projetos/arquivo`).
 */

export function ProjectsBoardPage() {
  const t = useT();
  useDocumentTitle(t('projetos.pages.title'));
  const [params, setParams] = useSearchParams();
  const selectedFromUrl = params.get('cupula') ?? undefined;

  const cupolas = useCupolas();
  const personal = cupolas.data?.items.find((item) => item.isPersonal);
  const cupolaId = selectedFromUrl ?? personal?.id;
  const canDelete = cupolas.data?.items.find((item) => item.id === cupolaId)?.role === 'owner';
  const query = cupolaId === undefined ? {} : { cupolaId };
  const board = useProjectBoard(query);
  const statuses = useProjectStatuses(cupolaId);
  const areas = useLifeAreas();
  const move = useMoveProject();
  const client = useQueryClient();
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [announcement, setAnnouncement] = useState('');
  const [statusesOpen, setStatusesOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const openCreate = useCallback(() => {
    setCreateOpen(true);
  }, []);
  useNewProjectShortcut(openCreate, !createOpen && editingId === null && !statusesOpen);

  const boardScroll = useRef<HTMLDivElement>(null);
  const [scrollbar, setScrollbar] = useState({ visible: false, left: 0, width: 1 });
  const boardData = board.data;
  useEffect(() => {
    const element = boardScroll.current;
    if (element === null) return;
    const update = () => {
      const track = element.scrollWidth;
      setScrollbar(
        track > element.clientWidth + 1
          ? {
              visible: true,
              left: element.scrollLeft / track,
              width: element.clientWidth / track,
            }
          : { visible: false, left: 0, width: 1 },
      );
    };
    update();
    element.addEventListener('scroll', update, { passive: true });
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(update) : null;
    observer?.observe(element);
    return () => {
      element.removeEventListener('scroll', update);
      observer?.disconnect();
    };
  }, [boardData]);

  const total = board.data?.statuses.reduce((sum, group) => sum + group.projects.length, 0) ?? 0;
  const areaList = areas.data?.items ?? [];

  const changeCupola = (next: string) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('cupula', next);
      return copy;
    });
  };

  const moveProject = (project: ProjectCard, status: ProjectCard['status']) => {
    if (project.status.id === status.id) return;
    // Atualização otimista (7.2): o card muda de coluna antes da resposta. O retrato
    // anterior volta se o servidor recusar; no sucesso, a invalidação do hook confirma.
    const key = projectsKeys.board(query);
    const before = client.getQueryData<ProjectBoard>(key);
    if (before !== undefined) {
      client.setQueryData<ProjectBoard>(key, {
        ...before,
        statuses: before.statuses.map((group) => {
          if (group.status.id === status.id) {
            return {
              ...group,
              projects: [...group.projects, { ...project, status }],
            };
          }
          return {
            ...group,
            projects: group.projects.filter((item) => item.id !== project.id),
          };
        }),
      });
    }
    move({
      project,
      status,
      onMoved: (next) => {
        setAnnouncement(t('projetos.board.moved', { status: next.name }));
      },
      onError: () => {
        if (before !== undefined) client.setQueryData(key, before);
      },
    });
  };

  const drop = (status: ProjectCard['status'], fallbackId: string | null) => {
    const project =
      board.data?.statuses
        .flatMap((group) => group.projects)
        .find((item) => item.id === draggingId || item.id === fallbackId) ?? undefined;
    setDraggingId(null);
    if (project !== undefined) moveProject(project, status);
  };

  const allStatuses =
    statuses.data?.items ?? board.data?.statuses.map((group) => group.status) ?? [];

  return (
    <div data-area="projects" className="grid gap-6">
      <ProjectsChrome
        active="board"
        cupolaId={cupolaId}
        onCupolaChange={changeCupola}
        actions={
          <>
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_PROJECT_SHORTCUT}
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('projetos.pages.newProject')}
            </Button>
            <Button
              variant="secondary"
              className="max-sm:min-h-11"
              iconStart={<Settings2 aria-hidden="true" />}
              onClick={() => {
                setStatusesOpen(true);
              }}
            >
              {t('projetos.pages.statuses')}
            </Button>
            <CupolasLink cupolaId={cupolaId} />
          </>
        }
      />

      <p role="status" aria-live="polite" className="sr-only">
        {announcement}
      </p>

      {board.isPending || cupolas.isPending || areas.isPending ? (
        <LoadingRows label={t('projetos.pages.loading')} rows={4} />
      ) : board.isError ? (
        <LoadError
          title={t('projetos.pages.errorTitle')}
          error={board.error}
          onRetry={() => {
            void board.refetch();
          }}
        />
      ) : total === 0 ? (
        <EmptyState
          title={t('projetos.pages.emptyTitle')}
          description={t('projetos.pages.emptyDescription')}
          action={
            <Button
              className="max-sm:min-h-11"
              aria-keyshortcuts={NEW_PROJECT_SHORTCUT}
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('projetos.pages.firstProject')}
            </Button>
          }
        />
      ) : (
        <div className="grid gap-1">
          <div
            ref={boardScroll}
            role="region"
            aria-label={t('projetos.board.label')}
            tabIndex={0}
            className="scroll-area min-h-0 min-w-0 overflow-x-auto overflow-y-hidden rounded-md pb-2"
          >
            <div className="grid w-full grid-flow-col auto-cols-[minmax(17rem,1fr)] items-start gap-3">
              {board.data.statuses
                .filter((group) => group.status.kind !== 'cancelled')
                .map((group) => {
                  const headingId = `projetos-status-${group.status.id}`;
                  return (
                    <section
                      key={group.status.id}
                      aria-labelledby={headingId}
                      className="grid min-w-0 gap-2 rounded-xl border border-line bg-surface-2 p-2"
                      onDragOver={(event) => {
                        if (draggingId === null) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = 'move';
                      }}
                      onDrop={(event) => {
                        event.preventDefault();
                        const id = event.dataTransfer.getData('text/plain');
                        drop(group.status, id.length > 0 ? id : null);
                      }}
                    >
                      <div className="grid gap-0.5 px-1 pt-1">
                        <h2 id={headingId} className="font-display text-lg font-medium text-ink">
                          <bdi>{group.status.name}</bdi>
                          {' — '}
                          {kindLabel(t, group.status.kind)}
                        </h2>
                        <p className="text-sm text-ink-3">
                          {t('projetos.board.count', { count: group.projects.length })}
                        </p>
                      </div>
                      {group.projects.length === 0 ? (
                        <p className="rounded-lg border border-dashed border-line p-4 text-center text-sm text-ink-3">
                          {t('projetos.board.emptyColumn')}
                        </p>
                      ) : (
                        <ul className="grid gap-2">
                          {group.projects.map((project) => (
                            <li key={project.id} className="min-w-0">
                              <article
                                aria-label={project.name}
                                className="min-w-0"
                                draggable
                                onDragStart={(event) => {
                                  event.dataTransfer.setData('text/plain', project.id);
                                  event.dataTransfer.effectAllowed = 'move';
                                  setDraggingId(project.id);
                                }}
                                onDragEnd={() => {
                                  setDraggingId(null);
                                }}
                              >
                                <ProjectCardItem
                                  project={project}
                                  areas={areaList}
                                  dragging={draggingId === project.id}
                                  menu={(item) => (
                                    <ProjectCardMenu
                                      project={item}
                                      statuses={allStatuses}
                                      canDelete={canDelete}
                                      onEdit={(target) => {
                                        setEditingId(target.id);
                                      }}
                                    />
                                  )}
                                />
                              </article>
                            </li>
                          ))}
                        </ul>
                      )}
                    </section>
                  );
                })}
            </div>
          </div>
          {scrollbar.visible ? (
            <div
              aria-hidden="true"
              onClick={(event) => {
                const element = boardScroll.current;
                if (element === null) return;
                const rect = event.currentTarget.getBoundingClientRect();
                const ratio = (event.clientX - rect.left) / rect.width;
                element.scrollLeft = ratio * (element.scrollWidth - element.clientWidth);
              }}
              className="relative h-1.5 cursor-pointer rounded-full bg-surface-3"
            >
              <span
                className="absolute inset-y-0 rounded-full bg-line-strong"
                style={{
                  left: `${String(scrollbar.left * 100)}%`,
                  width: `${String(scrollbar.width * 100)}%`,
                }}
              />
            </div>
          ) : null}
        </div>
      )}

      <StatusEditorDialog open={statusesOpen} cupolaId={cupolaId} onOpenChange={setStatusesOpen} />

      <ProjectDialog open={createOpen} cupolaId={cupolaId} onOpenChange={setCreateOpen} />

      <ProjectDialog
        open={editingId !== null}
        projectId={editingId}
        cupolaId={cupolaId}
        onOpenChange={(open) => {
          if (!open) setEditingId(null);
        }}
      />
    </div>
  );
}
