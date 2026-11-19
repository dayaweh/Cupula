import type { ProjectDetail } from '@cupula/contracts';
import { TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Card, EmptyState } from '@cupula/ui';
import { CalendarDays } from 'lucide-react';
import { useMemo, useState } from 'react';
import { useSettings } from '../../api/hooks.ts';
import { useProjectAgenda } from '../../api/projects-hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { AgendaItem } from '../calendar/agenda-item.tsx';
import {
  DETAIL_AGENDA_DAYS,
  addDetailDays,
  detailDayKeyOf,
  detailDayStartOf,
  formatDetailDay,
  upcomingDeadlines,
} from './detail-format.ts';

/**
 * Aba Agenda do projeto (contrato da fase 6, seções 2.7 e 7.4).
 *
 * Uma consulta só — `GET /projects/:id/agenda` — devolve os marcadores de prazo/marco, as
 * ocorrências das tarefas e os blocos de tempo do projeto, no contrato fechado do feed. A
 * tela reusa o `AgendaItem`, então ícone, cor e texto do bloco são os mesmos do calendário.
 *
 * A janela é a máxima do feed (62 dias), de hoje até o fim dela. Os "próximos prazos" saem do
 * detalhe (prazo final e marcos), que a tela já tem em mãos.
 */

export interface DetailAgendaProps {
  readonly project: ProjectDetail;
}

export function DetailAgenda({ project }: DetailAgendaProps) {
  const t = useT();
  const settings = useSettings();
  const timeZone = settings.data?.calendar.timeZone ?? TIME_ZONE;
  // Fixado na montagem: a janela não anda enquanto a pessoa lê a aba.
  const [now] = useState(() => Date.now());
  const clock = useMemo(() => {
    const today = detailDayKeyOf(now, timeZone);
    return {
      today,
      from: detailDayStartOf(today, timeZone),
      to: detailDayStartOf(addDetailDays(today, DETAIL_AGENDA_DAYS), timeZone),
    };
  }, [now, timeZone]);

  const agenda = useProjectAgenda(project.id, { from: clock.from, to: clock.to });
  const items = agenda.data?.items ?? [];
  const deadlines = upcomingDeadlines(project, clock.today);

  return (
    <Card
      padding="md"
      role="region"
      aria-label={t('projetos.detail.agendaLabel', { name: project.name })}
      className="grid gap-4"
    >
      <div className="flex items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <CalendarDays aria-hidden="true" className="size-5" />
        </span>
        <div className="grid min-w-0 gap-0.5">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('projetos.detail.tabAgenda')}
          </h2>
          <p className="text-sm text-ink-3">{t('projetos.detail.agendaEmptyDescription')}</p>
        </div>
      </div>

      {agenda.isPending ? (
        <LoadingRows label={t('projetos.detail.agendaLoading')} rows={3} />
      ) : agenda.isError ? (
        <LoadError
          title={t('projetos.detail.agendaError')}
          error={agenda.error}
          onRetry={() => {
            void agenda.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          size="sm"
          title={t('projetos.detail.agendaEmpty')}
          description={t('projetos.detail.agendaEmptyDescription')}
        />
      ) : (
        <ul className="grid gap-1.5">
          {items.map((occurrence) => (
            <li key={`${occurrence.kind}:${occurrence.id}:${String(occurrence.occurrenceAt)}`}>
              <AgendaItem occurrence={occurrence} displayTimeZone={timeZone} />
            </li>
          ))}
        </ul>
      )}

      <section
        aria-label={t('projetos.detail.upcomingTitle')}
        className="grid gap-2 border-t border-line pt-3"
      >
        <h3 className="font-display text-lg leading-snug font-medium text-ink">
          {t('projetos.detail.upcomingTitle')}
        </h3>
        {deadlines.length === 0 ? (
          <p className="text-sm text-ink-3">{t('projetos.detail.upcomingEmpty')}</p>
        ) : (
          <ul className="grid gap-1">
            {deadlines.map((deadline) => (
              <li
                key={deadline.key}
                className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5"
              >
                <span className="min-w-0 break-words text-md text-ink">
                  {deadline.kind === 'deadline' ? (
                    t('projetos.detail.upcomingDeadline')
                  ) : (
                    <bdi>{t('projetos.detail.upcomingMilestone', { title: deadline.title })}</bdi>
                  )}
                </span>
                <span className="text-sm text-ink-3 tabular-nums">
                  {formatDetailDay(deadline.day)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </Card>
  );
}
