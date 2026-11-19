import type { ProjectPalette, ProjectStatusKind } from '@cupula/contracts';

/**
 * Status do projeto (contrato da fase 6, seção 2.3).
 *
 * Módulo **puro** da lista inicial, do padrão de criação e do `closed_at` derivado. O tipo
 * é fixo: renomear ou recolorir não o muda. Quadro, lista, arquivo, Início, calendário e
 * metas leem o tipo, nunca o nome.
 */

/** Um status padrão, na ordem em que nasce na cúpula (2.3). */
export interface DefaultProjectStatus {
  readonly name: string;
  readonly kind: ProjectStatusKind;
  readonly palette: ProjectPalette;
  readonly position: number;
}

/** Os seis status de toda cúpula nova, na ordem da tabela da 2.3. */
export const DEFAULT_PROJECT_STATUSES = [
  { name: 'Ideia', kind: 'not_started', palette: 'blue', position: 0 },
  { name: 'Planejado', kind: 'not_started', palette: 'violet', position: 1 },
  { name: 'Em andamento', kind: 'active', palette: 'amber', position: 2 },
  { name: 'Pausado', kind: 'paused', palette: 'orange', position: 3 },
  { name: 'Concluído', kind: 'done', palette: 'green', position: 4 },
  { name: 'Cancelado', kind: 'cancelled', palette: 'red', position: 5 },
] as const satisfies readonly DefaultProjectStatus[];

/** O mínimo que a escolha do padrão precisa de um status. */
export interface ProjectStatusOrder {
  readonly id: string;
  readonly kind: ProjectStatusKind;
  readonly position: number;
}

/** `cancelled` sai do quadro e vai para o arquivo (2.3). */
export function isArchiveKind(kind: ProjectStatusKind): boolean {
  return kind === 'cancelled';
}

/** `done` e `cancelled` preenchem `closed_at` (2.3). */
export function isClosedKind(kind: ProjectStatusKind): boolean {
  return kind === 'done' || kind === 'cancelled';
}

/**
 * Status de um projeto criado sem `status_id` (2.3): o primeiro `not_started` por posição;
 * sem nenhum, o primeiro status da cúpula. Lista vazia devolve nulo (toda cúpula deveria
 * ter ao menos um status, mas o módulo não inventa um).
 */
export function defaultStatusFor<T extends ProjectStatusOrder>(statuses: readonly T[]): T | null {
  const ordered = [...statuses].sort((left, right) => left.position - right.position);
  return ordered.find((status) => status.kind === 'not_started') ?? ordered[0] ?? null;
}

/**
 * `closed_at` do projeto ao entrar no status (2.3): o instante `now` quando o tipo fecha e
 * o campo estava vazio; o instante original quando o projeto já estava fechado (não reinicia
 * ao trocar de status fechado); nulo quando sai do fechado.
 */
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
