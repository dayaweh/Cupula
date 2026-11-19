import type { ProjectCard } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState } from '@cupula/ui';
import { RotateCcw } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useLifeAreas } from '../../api/hooks.ts';
import { useProjectArchive, useProjectStatuses } from '../../api/projects-hooks.ts';
import { useCupolas } from '../../api/cupolas-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { MoveProjectDialog } from './move-dialog.tsx';
import { CupolasLink, ProjectsChrome } from './page-chrome.tsx';
import { ProjectRow } from './project-row.tsx';

/**
 * Arquivo de Projetos (contrato da fase 6, seções 2.3 e 7.3).
 *
 * Só os de status tipo `cancelled`; "Reabrir" escolhe um status não cancelado e devolve o
 * projeto ao quadro. O `closed_at` que ordena o arquivo é derivado do tipo no servidor; a
 * lista de cards não o carrega, então a linha mostra o status de cancelamento e o prazo.
 */

const OPEN_KINDS = ['not_started', 'active', 'paused', 'done'] as const;

export function ProjectsArchivePage() {
  const t = useT();
  useDocumentTitle(t('projetos.archive.title'));
  const [params, setParams] = useSearchParams();
  const selectedFromUrl = params.get('cupula') ?? undefined;
  const cupolas = useCupolas();
  const personal = cupolas.data?.items.find((item) => item.isPersonal);
  const cupolaId = selectedFromUrl ?? personal?.id;

  const areas = useLifeAreas();
  const statuses = useProjectStatuses(cupolaId);
  const query = cupolaId === undefined ? {} : { cupolaId };
  const archive = useProjectArchive(query);
  const [reopening, setReopening] = useState<ProjectCard | null>(null);

  const changeCupola = (next: string) => {
    setParams((current) => {
      const copy = new URLSearchParams(current);
      copy.set('cupula', next);
      return copy;
    });
  };

  const items = archive.data?.items ?? [];

  return (
    <div data-area="projects" className="grid gap-6">
      <ProjectsChrome
        active="archive"
        cupolaId={cupolaId}
        onCupolaChange={changeCupola}
        actions={<CupolasLink cupolaId={cupolaId} />}
      />

      {archive.isPending || cupolas.isPending || areas.isPending ? (
        <LoadingRows label={t('projetos.archive.loading')} rows={3} />
      ) : archive.isError ? (
        <LoadError
          title={t('projetos.archive.errorTitle')}
          error={archive.error}
          onRetry={() => {
            void archive.refetch();
          }}
        />
      ) : (
        <div role="region" aria-label={t('projetos.archive.label')} className="grid gap-3">
          <p className="text-sm text-ink-3" aria-live="polite">
            {t('projetos.archive.count', { count: items.length })}
          </p>
          {items.length === 0 ? (
            <EmptyState
              title={t('projetos.archive.emptyTitle')}
              description={t('projetos.archive.emptyDescription')}
              size="sm"
            />
          ) : (
            <ul className="grid gap-2">
              {items.map((project) => (
                <li key={project.id} className="min-w-0">
                  <article aria-label={project.name} className="min-w-0">
                    <ProjectRow
                      project={project}
                      areas={areas.data?.items ?? []}
                      reopen={
                        <Button
                          variant="secondary"
                          size="sm"
                          className="h-auto max-w-full min-w-0 whitespace-normal py-1.5 text-left max-sm:min-h-11"
                          iconStart={<RotateCcw aria-hidden="true" />}
                          onClick={() => {
                            setReopening(project);
                          }}
                        >
                          <span className="min-w-0 whitespace-normal break-words">
                            {t('projetos.archive.reopen', { name: project.name })}
                          </span>
                        </Button>
                      }
                    />
                  </article>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      <MoveProjectDialog
        project={reopening}
        statuses={statuses.data?.items ?? []}
        allowedKinds={OPEN_KINDS}
        title={t('projetos.archive.reopenTitle')}
        description={
          reopening === null
            ? ''
            : t('projetos.archive.reopenDescription', { name: reopening.name })
        }
        successTitle={t('projetos.archive.reopened')}
        onOpenChange={(open) => {
          if (!open) setReopening(null);
        }}
      />
    </div>
  );
}
