import type { AgendaOccurrence } from '@cupula/contracts';
import { formatDateLong } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, Skeleton } from '@cupula/ui';
import { useId } from 'react';
import { LoadError } from '../../query-state.tsx';
import { AgendaItem, agendaSummary } from '../agenda-item.tsx';
import { localDay } from '../fullcalendar-adapter.tsx';

/**
 * Visão de agenda — a visão acessível oficial do calendário (contrato da fase 2, seções
 * 7.2, 7.5, 7.6 e 7.7).
 *
 * A grade de mês/semana é o pior lugar da web para teclado e leitor de tela (o spike da
 * D1 mediu: células sem `tabindex`, eventos sem nome, nenhuma região `aria-live`). Aqui
 * é uma lista por dia: `Tab` percorre os itens em ordem cronológica, `Enter` abre,
 * `Espaço` marca e `Delete` pede confirmação; a troca de período é anunciada no
 * `aria-live` ("Novembro de 2026, 12 eventos, 4 tarefas").
 *
 * O componente recebe `AgendaOccurrence[]` e callbacks — nenhuma chamada de API. Quem
 * busca o feed (e pagina com `nextCursor`) é a tela; esta visão só desenha.
 */

export interface AgendaDayGroup {
  /** `AAAA-MM-DD` do dia do grupo, no fuso que manda naquele item (2.2). */
  readonly day: string;
  readonly items: readonly AgendaOccurrence[];
}

/** Instante de meio-dia UTC de um dia de calendário, para formatar sem trocar de dia. */
export function dayInstant(day: string): number {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(day);
  if (match === null) return Date.now();
  // Meio-dia UTC: a formatação do app é fixada em São Paulo e nunca cai no dia anterior.
  return Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3]), 12);
}

/**
 * Agrupa o feed por dia. Dia inteiro usa o **próprio** dia do evento (a data, 2.2);
 * item com hora usa o fuso do usuário, como a agenda do Google. Item de outro fuso
 * não "anda" de dia por causa da conversão.
 */
export function groupByDay(
  items: readonly AgendaOccurrence[],
  displayTimeZone: string,
): AgendaDayGroup[] {
  const groups = new Map<string, AgendaOccurrence[]>();
  for (const item of items) {
    const zone = item.allDay ? item.timeZone : displayTimeZone;
    const day = localDay(item.start, zone);
    const bucket = groups.get(day);
    if (bucket === undefined) groups.set(day, [item]);
    else bucket.push(item);
  }
  return [...groups.entries()]
    .sort(([left], [right]) => left.localeCompare(right))
    .map(([day, groupItems]) => ({
      day,
      items: [...groupItems].sort((left, right) =>
        left.start === right.start
          ? left.title.localeCompare(right.title)
          : left.start - right.start,
      ),
    }));
}

export interface AgendaViewProps {
  readonly items: readonly AgendaOccurrence[];
  /** Fuso do usuário (Configurações); é ele que agrupa os dias com hora (7.5). */
  readonly timeZone: string;
  /** Rótulo do período para o anúncio do `aria-live` — ex. "Novembro de 2026" (7.6). */
  readonly periodLabel?: string | undefined;
  readonly loading?: boolean | undefined;
  readonly error?: unknown;
  readonly onRetry?: (() => void) | undefined;
  /** `truncated` do servidor: há mais itens do que cabem na consulta (7.5). */
  readonly truncated?: boolean | undefined;
  readonly onOpenAgenda?: (() => void) | undefined;
  readonly onLoadMore?: (() => void) | undefined;
  readonly loadingMore?: boolean | undefined;
  readonly onCreate?: (() => void) | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onToggle?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly onDelete?: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** Nomes dos calendários, para o nome acessível do evento (7.6). */
  readonly sourceLabels?: ReadonlyMap<string, string> | undefined;
}

function sourceLabelOf(
  occurrence: AgendaOccurrence,
  sourceLabels: ReadonlyMap<string, string> | undefined,
): string | null {
  if (occurrence.sourceId === null || sourceLabels === undefined) return null;
  return sourceLabels.get(occurrence.sourceId) ?? null;
}

export function AgendaView({
  items,
  timeZone,
  periodLabel,
  loading = false,
  error,
  onRetry,
  truncated = false,
  onOpenAgenda,
  onLoadMore,
  loadingMore = false,
  onCreate,
  onOpen,
  onToggle,
  onDelete,
  sourceLabels,
}: AgendaViewProps) {
  const t = useT();
  const headingId = useId();
  const groups = groupByDay(items, timeZone);
  const summary = agendaSummary(items, t);
  const announcement =
    periodLabel === undefined
      ? summary
      : t('calendar.views.announce', { period: periodLabel, summary });

  return (
    <section
      aria-labelledby={headingId}
      aria-busy={loading || undefined}
      className="grid min-w-0 gap-4"
    >
      <h2 id={headingId} className="sr-only">
        {t('calendar.views.agenda.label')}
      </h2>

      {/* Troca de período e mudança do feed são anunciadas sem tirar o foco de onde está. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {announcement}
      </p>

      {error !== undefined ? (
        <LoadError
          title={t('calendar.views.errorTitle')}
          error={error}
          onRetry={() => {
            onRetry?.();
          }}
        />
      ) : loading && items.length === 0 ? (
        <div role="status" aria-label={t('calendar.views.loading')} className="grid gap-3">
          {Array.from({ length: 4 }, (_, index) => (
            <div key={index} className="grid gap-2">
              <Skeleton className="h-4 w-40" />
              <Skeleton shape="block" className="h-11 w-full" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('calendar.views.emptyTitle')}
          description={t('calendar.views.emptyDescription')}
          {...(onCreate === undefined
            ? {}
            : {
                action: (
                  <Button
                    onClick={() => {
                      onCreate();
                    }}
                  >
                    {t('calendar.views.emptyAction')}
                  </Button>
                ),
              })}
        />
      ) : (
        <>
          {loading ? (
            <span role="status" className="text-sm text-ink-3">
              {t('calendar.views.loading')}
            </span>
          ) : null}

          <div className="grid min-w-0 gap-6">
            {groups.map((group) => (
              <section
                key={group.day}
                aria-labelledby={`${headingId}-${group.day}`}
                className="grid min-w-0 gap-2"
              >
                <h3
                  id={`${headingId}-${group.day}`}
                  className="text-sm font-medium tracking-wide text-ink-3 uppercase"
                >
                  {formatDateLong(dayInstant(group.day), { weekday: true })}
                </h3>
                <ul className="grid min-w-0 gap-1.5">
                  {group.items.map((occurrence) => (
                    <li
                      key={`${occurrence.kind}:${occurrence.id}:${occurrence.occurrenceAt}`}
                      className="min-w-0"
                    >
                      <AgendaItem
                        occurrence={occurrence}
                        displayTimeZone={timeZone}
                        sourceLabel={sourceLabelOf(occurrence, sourceLabels)}
                        onOpen={onOpen}
                        onToggle={onToggle}
                        onDelete={onDelete}
                      />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>

          {truncated ? (
            <p className="flex flex-wrap items-center gap-2 rounded-md border border-line bg-surface-2 px-3 py-2 text-sm text-ink-2">
              <span className="min-w-0 flex-1">{t('calendar.views.truncated')}</span>
              {onOpenAgenda === undefined ? null : (
                <Button variant="ghost" size="sm" onClick={onOpenAgenda}>
                  {t('calendar.views.truncatedAction')}
                </Button>
              )}
            </p>
          ) : null}

          {onLoadMore === undefined ? null : (
            <Button
              variant="secondary"
              className="justify-self-center"
              loading={loadingMore}
              onClick={onLoadMore}
            >
              {t('calendar.views.loadMore')}
            </Button>
          )}
        </>
      )}
    </section>
  );
}
