import type { MessageKey } from '@cupula/i18n';
import type { AreaId } from '@cupula/ui';
import {
  CalendarDays,
  FolderKanban,
  House,
  NotebookPen,
  Plane,
  Sparkles,
  Target,
  UsersRound,
  Wallet,
  type LucideIcon,
} from 'lucide-react';

export interface AreaDefinition {
  id: AreaId;
  /** Caminho da rota, em português como o resto da interface. */
  path: string;
  icon: LucideIcon;
  labelKey: MessageKey;
}

/** As nove áreas, na ordem da barra lateral. */
export const AREAS = [
  { id: 'home', path: '/', icon: House, labelKey: 'nav.areas.home' },
  { id: 'calendar', path: '/calendario', icon: CalendarDays, labelKey: 'nav.areas.calendar' },
  { id: 'notes', path: '/anotacoes', icon: NotebookPen, labelKey: 'nav.areas.notes' },
  { id: 'goals', path: '/metas', icon: Target, labelKey: 'nav.areas.goals' },
  { id: 'finance', path: '/financas', icon: Wallet, labelKey: 'nav.areas.finance' },
  { id: 'projects', path: '/projetos', icon: FolderKanban, labelKey: 'nav.areas.projects' },
  { id: 'people', path: '/pessoas', icon: UsersRound, labelKey: 'nav.areas.people' },
  { id: 'travel', path: '/viagens', icon: Plane, labelKey: 'nav.areas.travel' },
  { id: 'dreams', path: '/sonhos', icon: Sparkles, labelKey: 'nav.areas.dreams' },
] as const satisfies readonly AreaDefinition[];

export const SETTINGS_PATH = '/configuracoes';
export const ACTIVITY_PATH = '/atividades';
export const STYLEGUIDE_PATH = '/styleguide';

/** Área dona do caminho atual. Telas fora das áreas ficam com a atmosfera do Início. */
export function areaForPath(pathname: string): AreaId {
  const match = AREAS.find(
    (area) => area.path !== '/' && (pathname === area.path || pathname.startsWith(`${area.path}/`)),
  );
  return match?.id ?? 'home';
}
