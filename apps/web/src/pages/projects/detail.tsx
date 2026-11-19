import type { CupolaRole } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@cupula/ui';
import { useParams } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useLifeAreas } from '../../api/hooks.ts';
import { useProject, useProjectStatuses, useProjectTasks } from '../../api/projects-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { DetailAgenda } from './detail-agenda.tsx';
import { DetailHeader } from './detail-header.tsx';
import { DetailMilestones } from './detail-milestones.tsx';
import { DetailNote } from './detail-note.tsx';
import { DetailTasks } from './detail-tasks.tsx';

/**
 * Detalhe do projeto (contrato da fase 6, seções 2.2, 2.4, 2.5, 2.6, 2.7 e 7.4).
 *
 * Cabeçalho com ícone, status, datas, área de quem vê e progresso; abas Tarefas (grupos por
 * marco e "Sem marco"), Marcos, Agenda e Nota. A página lê o papel na cúpula, porque é ele que
 * decide leitura e escrita no projeto inteiro (2.1 e 2.4).
 *
 * O roteador é da pista D4: exporte `ProjectDetailPage` em `/projetos/:projectId`.
 */

export function ProjectDetailPage() {
  const t = useT();
  const params = useParams();
  const projectId = params.projectId ?? '';
  const projectQuery = useProject(projectId);
  const tasksQuery = useProjectTasks(projectId);
  const cupolas = useCupolas();
  const areas = useLifeAreas();

  const project = projectQuery.data ?? null;
  const cupola = cupolas.data?.items.find((item) => item.id === project?.cupolaId) ?? null;
  // Sem papel conhecido, a tela nasce em leitura: nunca oferece escrita por engano (2.1).
  const role: CupolaRole = cupola?.role ?? 'viewer';
  const statuses = useProjectStatuses(project?.cupolaId);
  useDocumentTitle(project?.name ?? t('projetos.pages.title'));

  if (projectQuery.isPending) {
    return (
      <div data-area="projects" className="grid gap-6">
        <LoadingRows label={t('projetos.detail.loading')} rows={4} />
      </div>
    );
  }

  if (projectQuery.isError || project === null) {
    return (
      <div data-area="projects" className="grid gap-6">
        <LoadError
          title={t('projetos.detail.errorTitle')}
          error={projectQuery.error}
          onRetry={() => {
            void projectQuery.refetch();
          }}
        />
      </div>
    );
  }

  const taskCounts = new Map<string, number>();
  for (const group of tasksQuery.data?.groups ?? []) {
    if (group.milestone === null) continue;
    taskCounts.set(group.milestone.id, group.tasks.length);
  }

  return (
    <div data-area="projects" className="grid min-w-0 gap-6">
      <DetailHeader
        project={project}
        cupolaName={cupola?.name ?? null}
        role={role}
        statuses={statuses.data?.items ?? [project.status]}
        areas={areas.data?.items ?? []}
      />

      <Tabs defaultValue="tasks">
        <TabsList aria-label={t('projetos.detail.tabsLabel')}>
          <TabsTrigger value="tasks">{t('projetos.detail.tabTasks')}</TabsTrigger>
          <TabsTrigger value="milestones">{t('projetos.detail.tabMilestones')}</TabsTrigger>
          <TabsTrigger value="agenda">{t('projetos.detail.tabAgenda')}</TabsTrigger>
          <TabsTrigger value="note">{t('projetos.detail.tabNote')}</TabsTrigger>
        </TabsList>

        <TabsContent value="tasks">
          {tasksQuery.isPending ? (
            <LoadingRows label={t('projetos.detail.tasksLoading')} rows={3} />
          ) : tasksQuery.isError ? (
            <LoadError
              title={t('projetos.detail.tasksError')}
              error={tasksQuery.error}
              onRetry={() => {
                void tasksQuery.refetch();
              }}
            />
          ) : (
            <DetailTasks
              projectId={project.id}
              projectName={project.name}
              groups={tasksQuery.data.groups}
              milestones={project.milestones}
              canEdit={role !== 'viewer'}
            />
          )}
        </TabsContent>

        <TabsContent value="milestones">
          <DetailMilestones
            projectId={project.id}
            projectName={project.name}
            milestones={project.milestones}
            taskCounts={taskCounts}
            canEdit={role !== 'viewer'}
          />
        </TabsContent>

        <TabsContent value="agenda">
          <DetailAgenda project={project} />
        </TabsContent>

        <TabsContent value="note">
          <DetailNote project={project} role={project.note?.myRole ?? role} />
        </TabsContent>
      </Tabs>
    </div>
  );
}
