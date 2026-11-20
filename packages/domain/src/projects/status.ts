import type { ProjectPalette, ProjectStatusKind } from '@cupula/contracts';

export interface DefaultProjectStatus {
  readonly name: string;
  readonly kind: ProjectStatusKind;
  readonly palette: ProjectPalette;
  readonly position: number;
}

export const DEFAULT_PROJECT_STATUSES = [
  { name: 'Ideia', kind: 'not_started', palette: 'blue', position: 0 },
  { name: 'Planejado', kind: 'not_started', palette: 'violet', position: 1 },
  { name: 'Em andamento', kind: 'active', palette: 'amber', position: 2 },
  { name: 'Pausado', kind: 'paused', palette: 'orange', position: 3 },
  { name: 'Concluído', kind: 'done', palette: 'green', position: 4 },
  { name: 'Cancelado', kind: 'cancelled', palette: 'red', position: 5 },
] as const satisfies readonly DefaultProjectStatus[];

export interface ProjectStatusOrder {
  readonly id: string;
  readonly kind: ProjectStatusKind;
  readonly position: number;
}

export function isArchiveKind(kind: ProjectStatusKind): boolean {
  return kind === 'cancelled';
}

export function isClosedKind(kind: ProjectStatusKind): boolean {
  return kind === 'done' || kind === 'cancelled';
}

export function defaultStatusFor<T extends ProjectStatusOrder>(statuses: readonly T[]): T | null {
  const ordered = [...statuses].sort((left, right) => left.position - right.position);
  return ordered.find((status) => status.kind === 'not_started') ?? ordered[0] ?? null;
}

export function closedAtFor(
  kind: ProjectStatusKind,
  now: number,
  current: number | null,
): number | null {
  if (!isClosedKind(kind)) {
    return null;
  }
  return current ?? now;
}
