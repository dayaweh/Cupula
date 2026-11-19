import { useT } from '@cupula/i18n/react';
import { PageHeader, Select, cn } from '@cupula/ui';
import { FolderKanban } from 'lucide-react';
import type { ReactNode } from 'react';
import { Link, NavLink } from 'react-router';
import { useCupolas } from '../../api/cupolas-hooks.ts';

/**
 * Casca das telas de Projetos (contrato da fase 6, seções 7.1, 7.2, 7.3 e 7.8).
 *
 * O título, as três visões e o seletor de cúpula ficam iguais no quadro, na lista e no
 * arquivo; a cúpula escolhida vive na URL (`?cupula=`) para o link continuar valendo. A tela
 * de cúpulas troca o cabeçalho e esconde o seletor.
 */

export type ProjectsView = 'board' | 'list' | 'archive' | 'cupolas';

export function cupolaHref(path: string, cupolaId: string | undefined): string {
  return cupolaId === undefined ? path : `${path}?cupula=${encodeURIComponent(cupolaId)}`;
}

const VIEW_LINK =
  'inline-flex h-9 items-center rounded-md px-3 text-sm font-medium text-ink-2 ' +
  'hover:bg-surface-3 hover:text-ink aria-[current=page]:bg-surface aria-[current=page]:text-ink ' +
  'aria-[current=page]:shadow-relief max-sm:min-h-11';

export interface ProjectsChromeProps {
  readonly active: ProjectsView;
  readonly cupolaId?: string | undefined;
  readonly onCupolaChange?: (cupolaId: string) => void;
  readonly actions?: ReactNode;
}

export function ProjectsChrome({ active, cupolaId, onCupolaChange, actions }: ProjectsChromeProps) {
  const t = useT();
  const cupolas = useCupolas();
  const isCupolas = active === 'cupolas';

  return (
    <div className="grid gap-4">
      <PageHeader
        title={isCupolas ? t('projetos.cupolas.title') : t('projetos.pages.title')}
        description={
          isCupolas ? t('projetos.cupolas.description') : t('projetos.pages.description')
        }
        icon={<FolderKanban aria-hidden="true" />}
        actions={actions}
      />

      {isCupolas ? null : (
        <div className="flex flex-wrap items-end justify-between gap-3">
          <nav aria-label={t('projetos.pages.viewsLabel')}>
            <ul className="flex flex-wrap gap-1 rounded-lg border border-line bg-surface-2 p-1">
              <li>
                <NavLink to={cupolaHref('/projetos', cupolaId)} end className={VIEW_LINK}>
                  {t('projetos.pages.viewBoard')}
                </NavLink>
              </li>
              <li>
                <NavLink to={cupolaHref('/projetos/lista', cupolaId)} className={VIEW_LINK}>
                  {t('projetos.pages.viewList')}
                </NavLink>
              </li>
              <li>
                <NavLink to={cupolaHref('/projetos/arquivo', cupolaId)} className={VIEW_LINK}>
                  {t('projetos.pages.viewArchive')}
                </NavLink>
              </li>
            </ul>
          </nav>

          {onCupolaChange === undefined || cupolas.data === undefined ? null : (
            <label className="grid min-w-44 gap-1 text-sm font-medium text-ink">
              {t('projetos.pages.cupola')}
              <Select
                value={cupolaId ?? ''}
                onChange={(event) => {
                  onCupolaChange(event.target.value);
                }}
              >
                {cupolas.data.items.map((cupola) => (
                  <option key={cupola.id} value={cupola.id}>
                    {cupola.name}
                  </option>
                ))}
              </Select>
            </label>
          )}
        </div>
      )}
    </div>
  );
}

/** Link para as cúpulas, no mesmo cabeçalho das três visões. */
export function CupolasLink({ cupolaId }: { readonly cupolaId?: string | undefined }) {
  const t = useT();
  return (
    <Link
      to={cupolaHref('/projetos/cupulas', cupolaId)}
      className={cn(
        'inline-flex h-control-md items-center rounded-md border border-line-strong bg-surface px-4 text-md font-medium text-ink shadow-relief',
        'hover:border-control hover:bg-surface-2 max-sm:min-h-11',
      )}
    >
      {t('projetos.pages.cupolas')}
    </Link>
  );
}
