import type { RoutineDetail } from '@cupula/contracts';
import { TIME_ZONE } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Card,
  EmptyState,
  PageHeader,
  useToast,
} from '@cupula/ui';
import { ListChecks, Plus } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useDeleteRoutine, useRoutineDay, useRoutines } from '../../api/agenda-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { useSettings } from '../../api/hooks.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { formatDayLong, isDayKey, todayInZone } from './calendar-shell.tsx';
import { RoutineCard, RoutineListRow } from './routine-card.tsx';
import { RoutineEditor } from './routine-editor.tsx';

/**
 * Tela de rotinas (contrato da fase 2, seções 2.5, 7.1, 7.2 e 7.5–7.7, pista E4).
 *
 * Duas listas, uma verdade cada:
 *
 * - **Hoje** vem de `GET /routines/today`: as rotinas ativas do dia com o estado de cada
 *   passo. Marcar um passo é do cartão (`routine-card.tsx`), que anuncia a contagem em
 *   `aria-live` (7.6) e invalida o dia no cache (5.7).
 * - **Todas as rotinas** vem de `GET /routines`: o que existe, inclusive pausadas, com as
 *   ações de editar e excluir.
 *
 * Histórico de execução não é tela nesta fase (2.5): o dia mostra o dia. Os estados de
 * vazio, carregando e erro são os de 7.5, e conflito de revisão fica no editor, nunca aqui.
 *
 * O destino `?rotina=<id>` (2.14) abre o editor da rotina: é por onde a notificação e a
 * busca chegam.
 */

type EditorState =
  { readonly mode: 'create' } | { readonly mode: 'edit'; readonly routine: RoutineDetail };

function editorKey(editor: EditorState | null): string {
  if (editor === null) return 'fechado';
  if (editor.mode === 'create') return 'nova';
  return `${editor.routine.id}:${editor.routine.revision}`;
}

export default function RoutinesPage() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [params, setParams] = useSearchParams();
  const settings = useSettings();
  const timeZone = settings.data?.calendar.timeZone ?? TIME_ZONE;

  /*
   * `?rotina=<id>&dia=<AAAA-MM-DD>` é o destino da busca e da notificação (2.14): abre o
   * editor da rotina e mostra o bloco daquele dia, não o de hoje. Sem `?rotina`, o
   * parâmetro `dia` é ignorado e a tela continua sendo a do dia.
   */
  const linkedId = params.get('rotina');
  const requestedDay = params.get('dia');
  const linkedDay =
    linkedId !== null && requestedDay !== null && isDayKey(requestedDay) ? requestedDay : null;
  const today = todayInZone(timeZone);
  const dayHeading =
    linkedDay !== null && linkedDay !== today
      ? t('calendar.shell.routineDayLabel', { date: formatDayLong(linkedDay, timeZone) })
      : t('calendar.routines.page.todayTitle');
  const emptyDayTitle =
    linkedDay !== null && linkedDay !== today
      ? t('calendar.shell.routineDayEmpty')
      : t('calendar.routines.page.emptyDayTitle');

  const day = useRoutineDay(linkedDay ?? undefined);
  const routines = useRoutines();
  const remove = useDeleteRoutine();
  const [editor, setEditor] = useState<EditorState | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<RoutineDetail | null>(null);

  const routineItems = routines.data?.items ?? [];
  const dayItems = day.data?.items ?? [];
  const totals = dayItems.reduce(
    (sum, item) => ({ checked: sum.checked + item.checked, total: sum.total + item.total }),
    { checked: 0, total: 0 },
  );

  /*
   * O destino `?rotina=<id>` (2.14) abre o editor assim que a lista chega, sem efeito:
   * o estado derivado some quando o parâmetro é limpo, e o que a pessoa abriu na tela
   * manda mais que o link.
   */
  const linked = linkedId === null ? undefined : routineItems.find((item) => item.id === linkedId);
  const editorView: EditorState | null =
    editor ?? (linked === undefined ? null : { mode: 'edit', routine: linked });

  const openCreate = () => {
    setEditor({ mode: 'create' });
  };

  // O cartão do dia só conhece o id; o detalhe (passos, lembrete, ativa) vem da lista.
  const openEdit = (routineId: string) => {
    const found = routineItems.find((item) => item.id === routineId);
    if (found !== undefined) setEditor({ mode: 'edit', routine: found });
  };

  const closeEditor = () => {
    setEditor(null);
    if (!params.has('rotina') && !params.has('dia')) return;
    // O parâmetro é de uma chegada só: limpo, recarregar a tela não reabre o diálogo.
    const next = new URLSearchParams(params);
    next.delete('rotina');
    next.delete('dia');
    setParams(next, { replace: true });
  };

  const confirmDelete = () => {
    if (deleteTarget === null) return;
    remove.mutate(deleteTarget.id, {
      onSuccess: () => {
        setDeleteTarget(null);
        toast({ tone: 'success', title: t('calendar.routines.row.removed') });
      },
      onError: (error) => {
        notifyError(error, t('calendar.routines.row.removeFailed'));
      },
    });
  };

  return (
    <div className="grid gap-8">
      <PageHeader
        title={t('calendar.routines.page.title')}
        description={t('calendar.routines.page.description')}
        icon={<ListChecks aria-hidden="true" />}
        actions={
          <Button
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            onClick={openCreate}
          >
            {t('calendar.routines.page.newRoutine')}
          </Button>
        }
      />

      {routines.isPending ? (
        <LoadingRows label={t('calendar.routines.page.loading')} rows={3} />
      ) : routines.isError ? (
        <LoadError
          title={t('calendar.routines.page.errorTitle')}
          error={routines.error}
          onRetry={() => {
            void routines.refetch();
            void day.refetch();
          }}
        />
      ) : routineItems.length === 0 ? (
        <EmptyState
          title={t('calendar.routines.page.emptyTitle')}
          description={t('calendar.routines.page.emptyDescription')}
          action={
            <Button
              className="max-sm:min-h-11"
              iconStart={<Plus aria-hidden="true" />}
              onClick={openCreate}
            >
              {t('calendar.routines.page.emptyAction')}
            </Button>
          }
        />
      ) : (
        <>
          <section aria-labelledby="rotinas-hoje" className="grid gap-4">
            <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
              <h2
                id="rotinas-hoje"
                className="font-display text-xl leading-snug font-medium text-ink"
              >
                {dayHeading}
              </h2>
              {day.data === undefined || totals.total === 0 ? null : (
                <p className="text-sm text-ink-3 tabular-nums">
                  {t('calendar.routines.page.daySummary', {
                    count: totals.total,
                    checked: totals.checked,
                    total: totals.total,
                  })}
                </p>
              )}
            </div>

            {day.isPending ? (
              <LoadingRows label={t('calendar.routines.page.dayLoading')} rows={2} />
            ) : day.isError ? (
              <LoadError
                size="sm"
                title={t('calendar.routines.page.dayErrorTitle')}
                error={day.error}
                onRetry={() => {
                  void day.refetch();
                }}
              />
            ) : dayItems.length === 0 ? (
              <Card variant="inset" padding="md" className="grid gap-1">
                <p className="text-md text-ink-2">{emptyDayTitle}</p>
                <p className="text-sm text-ink-3">
                  {t('calendar.routines.page.emptyDayDescription')}
                </p>
              </Card>
            ) : (
              <ul className="grid gap-4">
                {dayItems.map((status) => (
                  <li
                    key={status.routineId}
                    data-linked={status.routineId === linkedId ? 'true' : undefined}
                    className="min-w-0 rounded-xl data-[linked=true]:ring-2 data-[linked=true]:ring-action"
                  >
                    <RoutineCard
                      status={status}
                      onEdit={() => {
                        openEdit(status.routineId);
                      }}
                    />
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section aria-labelledby="rotinas-todas" className="grid gap-4">
            <h2
              id="rotinas-todas"
              className="font-display text-xl leading-snug font-medium text-ink"
            >
              {t('calendar.routines.page.allTitle')}
            </h2>
            <ul className="grid gap-3">
              {routineItems.map((routine) => (
                <li key={routine.id} className="min-w-0">
                  <RoutineListRow
                    routine={routine}
                    onEdit={() => {
                      setEditor({ mode: 'edit', routine });
                    }}
                    onDelete={() => {
                      setDeleteTarget(routine);
                    }}
                  />
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {/* Remonta por destino: reabrir para outra rotina nunca herda o rascunho anterior. */}
      <RoutineEditor
        key={editorKey(editorView)}
        open={editorView !== null}
        routine={editorView !== null && editorView.mode === 'edit' ? editorView.routine : null}
        onOpenChange={(open) => {
          if (!open) closeEditor();
        }}
      />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open) setDeleteTarget(null);
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('calendar.routines.row.deleteTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('calendar.routines.row.deleteDescription')}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={remove.isPending} onClick={confirmDelete}>
                {t('calendar.routines.row.deleteConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
