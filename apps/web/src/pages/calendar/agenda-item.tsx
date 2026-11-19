import {
  AGENDA_KINDS,
  type AgendaIconName,
  type AgendaKind,
  type AgendaOccurrence,
  type CalendarPalette,
} from '@cupula/contracts';
import { FORMAT_LOCALE, formatNumber, type MessageKey, type Translate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, cn, useToast, type AreaId } from '@cupula/ui';
import {
  AlarmClock,
  CalendarDays,
  Check,
  FolderKanban,
  Globe,
  ListChecks,
  SquareCheck,
  Wallet,
  type LucideIcon,
} from 'lucide-react';
import type { KeyboardEvent } from 'react';
import { useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useClearFinanceTransaction } from '../../api/finance-hooks.ts';
import { GoogleMirrorMark } from './google-mirror-mark.tsx';

/**
 * O chip unificado do feed (contrato da fase 2, seções 7.2, 7.4 e 7.6; fase 3, seção 7.4).
 *
 * Toda fonte chega como `AgendaOccurrence`, então evento, tarefa, rotina e lembrete usam
 * o **mesmo** componente na grade compacta, na visão de agenda e no rótulo lido pelo
 * leitor de tela. A cor nunca é o único indicador (7.4): o item sempre leva ícone da
 * fonte, e o nome acessível diz o tipo ("evento", "tarefa", "rotina", "lembrete").
 *
 * Na fase 3, o evento que veio do Google leva a nuvem com o texto "do Google" antes do
 * título, e o mesmo texto entra no nome acessível — o `aria-label` do botão substitui o
 * conteúdo, então a marca precisa estar nos dois lugares para não sumir para quem usa
 * leitor de tela. A origem vem do `meta.origin` do feed (5.2), sem consulta extra.
 *
 * A identidade visual sai de tokens: `palette` vira `data-area`, e as classes
 * `bg-area-soft`/`text-area-deep` leem `--area-*` do escopo. Nada de `#RRGGBB` aqui (2.3).
 */

/**
 * As oito paletas do contrato sobre as nove paletas de área do design system (2.3).
 * Azul é a área do calendário; as demais seguem o matiz das áreas já validadas.
 */
export const AREA_BY_PALETTE = {
  blue: 'calendar',
  amber: 'notes',
  orange: 'goals',
  green: 'finance',
  violet: 'projects',
  red: 'people',
  teal: 'travel',
  magenta: 'dreams',
} as const satisfies Record<CalendarPalette, AreaId>;

const ICON_BY_NAME = {
  'calendar-days': CalendarDays,
  'square-check': SquareCheck,
  'list-checks': ListChecks,
  'alarm-clock': AlarmClock,
  // Fase 5, I1: vencimento de conta ou de fatura na mesma carteira visual das Finanças.
  wallet: Wallet,
  // Fase 6, I2: o marcador de prazo/marco de projeto usa o ícone da área de Projetos.
  'folder-kanban': FolderKanban,
} as const satisfies Record<AgendaIconName, LucideIcon>;

const KIND_LABEL_KEY = {
  event: 'calendar.views.kinds.event',
  task: 'calendar.views.kinds.task',
  routine: 'calendar.views.kinds.routine',
  reminder: 'calendar.views.kinds.reminder',
  habit: 'calendar.views.kinds.habit',
  // O bloco `finance` é da pista D (fase 5, 9.6): a fonte nova nasce lá.
  bill: 'finance.calendar.kind',
  // Fase 6, I2: prazo e marco de projeto são itens de dia inteiro da fonte "Projetos".
  project: 'projetos.calendar.kindProject',
} as const satisfies Record<AgendaKind, MessageKey>;

const COUNT_KEY = {
  event: 'calendar.views.counts.event',
  task: 'calendar.views.counts.task',
  routine: 'calendar.views.counts.routine',
  reminder: 'calendar.views.counts.reminder',
  habit: 'calendar.views.counts.habit',
  bill: 'finance.calendar.count',
  project: 'projetos.calendar.countProject',
} as const satisfies Record<AgendaKind, MessageKey>;

const timeFormatters = new Map<string, Intl.DateTimeFormat>();

function timeFormatter(timeZone: string): Intl.DateTimeFormat {
  const cached = timeFormatters.get(timeZone);
  if (cached !== undefined) return cached;
  let formatter: Intl.DateTimeFormat;
  try {
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, {
      timeZone,
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  } catch {
    // Fuso ausente na base tz desta máquina (6.2): cai para UTC sem quebrar a lista.
    formatter = new Intl.DateTimeFormat(FORMAT_LOCALE, {
      timeZone: 'UTC',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }
  timeFormatters.set(timeZone, formatter);
  return formatter;
}

/** Hora de parede no fuso pedido — nunca a do processo (o evento manda, 2.2). */
export function timeInZone(instant: number, timeZone: string): string {
  return timeFormatter(timeZone).format(new Date(instant));
}

/**
 * A tarefa concluída (e o hábito cumprido) continuam na agenda, mas marcados (2.6 e I1). O
 * bloco de tempo de uma tarefa concluída também fica marcado: o bloco continua na grade como
 * registro do tempo alocado e diz, em texto e ícone, que a tarefa já foi feita (fase 6, 2.7).
 */
export function isOccurrenceDone(occurrence: AgendaOccurrence): boolean {
  if (occurrence.kind === 'task') return occurrence.meta.status === 'done';
  if (occurrence.kind === 'habit') return occurrence.meta.done === true;
  if (occurrence.kind === 'event') {
    return occurrence.meta.taskId !== undefined && occurrence.meta.status === 'done';
  }
  return false;
}

/**
 * Valor do dia de um hábito, como o chip de dia inteiro mostra (fase 4, I1): `1,5/3 L`.
 * Nulo em hábito de caixa e quando o feed não trouxe o valor — aí só o cumprido aparece.
 */
export function habitValueLabel(occurrence: AgendaOccurrence): string | null {
  if (occurrence.kind !== 'habit') return null;
  const { value, target, unit } = occurrence.meta;
  if (value === undefined || target === null || target === undefined) return null;
  const current = formatNumber(value, { maximumFractionDigits: 3 });
  const goal = formatNumber(target, { maximumFractionDigits: 3 });
  return unit === null || unit === undefined ? `${current}/${goal}` : `${current}/${goal} ${unit}`;
}

/** Evento que veio do Google (`meta.origin`, fase 3, 5.2); só o provedor de eventos o preenche. */
export function isGoogleEvent(occurrence: AgendaOccurrence): boolean {
  return occurrence.kind === 'event' && occurrence.meta.origin === 'google';
}

function stepsLabel(occurrence: AgendaOccurrence, t: Translate): string | null {
  const total = occurrence.meta.totalSteps;
  if (occurrence.kind !== 'routine' || total === undefined || total <= 0) return null;
  // O plural concorda com o total ("1 de 3 passos", "0 de 1 passo"), não com os feitos.
  return t('calendar.views.steps', { count: total, checked: occurrence.meta.checkedSteps ?? 0 });
}

/** Rótulo do período visível: `10:00–11:00` ou `dia inteiro` (7.6). */
export function occurrenceWhen(
  occurrence: AgendaOccurrence,
  displayTimeZone: string,
  t: Translate,
): string {
  if (occurrence.allDay) return t('calendar.views.allDay');
  // Hora no fuso de quem lê: a mesma em que o bloco é posicionado na grade (QA-2-09).
  const start = timeInZone(occurrence.start, displayTimeZone);
  const end = timeInZone(occurrence.end, displayTimeZone);
  const range = t('calendar.views.timeRange', { start, end });
  // Fuso do evento diferente do do usuário ganha marca também no nome lido (7.5).
  return occurrence.timeZone === displayTimeZone ? range : `${range} (${occurrence.timeZone})`;
}

/** Nome do calendário da ocorrência, quando ela vem de um (7.6). */
export function occurrenceSourceLabel(
  occurrence: AgendaOccurrence,
  sourceLabels: ReadonlyMap<string, string> | undefined,
): string | null {
  if (occurrence.sourceId === null || sourceLabels === undefined) return null;
  return sourceLabels.get(occurrence.sourceId) ?? null;
}

/**
 * Rótulo curto do fuso para o chip da grade (QA-2-09): `Europe/Lisbon` → `Lisbon`. A marca é
 * o que diz, na própria hora visível, que aquele horário não é o do usuário.
 */
export function shortZoneLabel(timeZone: string): string {
  const parts = timeZone.split('/');
  const last = parts.at(-1) ?? timeZone;
  return last.replaceAll('_', ' ');
}

/**
 * Destino interno que o servidor montou no feed (`meta.link`, 2.14 e QA-2-08): lembrete avulso
 * → `/?lembrete=<id>` (o cartão de lembretes da Início), lembrete de nota →
 * `/anotacoes/<id>#b-<blockId>`. Só caminho do **próprio app**: `http(s)://` é o link do
 * evento (6.3), que abre no diálogo e não tira a pessoa da tela; `//host` (protocolo
 * relativo) e barra invertida ficam de fora pela mesma razão.
 */
export function internalOccurrenceLink(occurrence: AgendaOccurrence): string | null {
  const link = occurrence.meta.link;
  if (link === null || link === undefined || link.length === 0) return null;
  if (!link.startsWith('/') || link.startsWith('//')) return null;
  if (link.includes('\\') || /\s/.test(link)) return null;
  return link;
}

export interface AgendaItemLabelInput {
  readonly occurrence: AgendaOccurrence;
  readonly displayTimeZone: string;
  readonly sourceLabel?: string | null | undefined;
  readonly t: Translate;
}

/**
 * Nome acessível do item, no formato do contrato 7.6:
 * `10:00–11:00, Dentista, evento do calendário Pessoal`.
 *
 * Evento espelhado do Google fecha com a marca ("do Google", 7.4), porque o botão tem
 * `aria-label` e o texto desenhado dentro dele não chega ao leitor de tela.
 */
export function agendaItemLabel({
  occurrence,
  displayTimeZone,
  sourceLabel,
  t,
}: AgendaItemLabelInput): string {
  const when = occurrenceWhen(occurrence, displayTimeZone, t);
  const kind = t(KIND_LABEL_KEY[occurrence.kind]);
  const name =
    occurrence.kind === 'event' && sourceLabel !== null && sourceLabel !== undefined
      ? t('calendar.views.itemLabelSource', {
          when,
          title: occurrence.title,
          kind,
          source: sourceLabel,
        })
      : t('calendar.views.itemLabel', { when, title: occurrence.title, kind });

  const parts = [name];
  const steps = stepsLabel(occurrence, t);
  if (steps !== null) parts.push(steps);
  const habitValue = habitValueLabel(occurrence);
  if (habitValue !== null) parts.push(habitValue);
  // Fase 6, I2: a tarefa (e o bloco) de projeto diz de qual projeto veio, não só a cor (2.7).
  // O marcador de prazo/marco (`project`) já traz o nome do projeto no título, então não repete.
  const projectName = occurrence.meta.projectName;
  if (projectName !== undefined && (occurrence.kind === 'task' || occurrence.kind === 'event')) {
    parts.push(t('projetosCalendario.itemProject', { name: projectName }));
  }
  if (isOccurrenceDone(occurrence)) {
    parts.push(
      t(occurrence.kind === 'habit' ? 'goals.habits.agendaDone' : 'calendar.views.taskDone'),
    );
  }
  if (isGoogleEvent(occurrence)) parts.push(t('calendar.google.mark'));
  return parts.join(', ');
}

/** Resumo curto do período para o `aria-live` e para o estado vazio (7.6). */
export function agendaSummary(items: readonly AgendaOccurrence[], t: Translate): string {
  const counts = new Map<AgendaKind, number>();
  for (const item of items) counts.set(item.kind, (counts.get(item.kind) ?? 0) + 1);
  const parts: string[] = [];
  for (const kind of AGENDA_KINDS) {
    const count = counts.get(kind) ?? 0;
    if (count > 0) parts.push(t(COUNT_KEY[kind], { count }));
  }
  return parts.length > 0 ? parts.join(', ') : t('calendar.views.counts.empty');
}

/**
 * Destino do vencimento de finanças (fase 5, I1). Fatura abre o cartão no **mês do
 * vencimento** (`?mes=`); ocorrência de recorrência abre a recorrência para confirmar; conta
 * prevista abre a conta dela. Devolve só caminho interno do app.
 */
export function billDestination(occurrence: AgendaOccurrence): string | null {
  if (occurrence.kind !== 'bill') return null;
  const meta = occurrence.meta;
  if (meta.billOrigin === 'statement') {
    if (meta.accountId === undefined) return null;
    const month = new Date(occurrence.start).toISOString().slice(0, 7);
    return `/financas/contas/${encodeURIComponent(meta.accountId)}?mes=${month}`;
  }
  if (meta.billOrigin === 'recurrence') {
    if (meta.recurrenceId === undefined) return null;
    return `/financas/recorrencias?recorrencia=${encodeURIComponent(meta.recurrenceId)}`;
  }
  if (meta.accountId === undefined) return null;
  return `/financas/contas/${encodeURIComponent(meta.accountId)}`;
}

export interface AgendaItemProps {
  readonly occurrence: AgendaOccurrence;
  /** Fuso do usuário, para marcar item de outro fuso (7.5). Padrão: o do próprio item. */
  readonly displayTimeZone?: string | undefined;
  /** Nome do calendário, quando a ocorrência vem de um (7.6). */
  readonly sourceLabel?: string | null | undefined;
  /** `row` na visão de agenda; `chip` na grade compacta do mês (7.7). */
  readonly variant?: 'row' | 'chip' | undefined;
  readonly onOpen?: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** Ação de `Espaço`: concluir tarefa / marcar passo (7.6). */
  readonly onToggle?: ((occurrence: AgendaOccurrence) => void) | undefined;
  /** Ação de `Delete`: a tela pede confirmação antes de apagar (7.6). */
  readonly onDelete?: ((occurrence: AgendaOccurrence) => void) | undefined;
  readonly className?: string | undefined;
}

const ROW_CLASSES =
  'flex min-h-11 w-full min-w-0 items-center gap-2.5 rounded-md border border-line bg-surface px-3 py-2 ' +
  'text-left text-md text-ink transition-[background-color,border-color] duration-(--dur-1) ease-soft ' +
  'hover:border-line-strong hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-action';

const CHIP_CLASSES =
  'inline-flex min-h-6 max-w-full min-w-0 items-center gap-1.5 rounded-sm bg-area-soft px-2 py-0.5 ' +
  'text-2xs font-medium text-area-deep focus-visible:outline-2 focus-visible:outline-offset-2 ' +
  'focus-visible:outline-action';

/**
 * Chip e linha do feed. `Tab` percorre em ordem cronológica (quem ordena é a tela);
 * `Enter` abre, `Espaço` marca e `Delete` pede confirmação (7.6). O arrastar nunca é o
 * único caminho: o menu do item fica na tela, e aqui o botão já é o caminho de teclado.
 *
 * O vencimento (`bill`, fase 5, I1) ganha a ação "Pagar"/"Receber" na visão de lista:
 * lançamento previsto confirma pelo `clear`; ocorrência ainda virtual abre a recorrência.
 * Na grade o item continua só um chip, sem ação, como as outras fontes.
 */
export function AgendaItem(props: AgendaItemProps) {
  if (props.occurrence.kind === 'bill' && props.variant !== 'chip') {
    return <BillAgendaRow {...props} />;
  }
  return <AgendaRow {...props} />;
}

function AgendaRow({
  occurrence,
  displayTimeZone,
  sourceLabel,
  variant = 'row',
  onOpen,
  onToggle,
  onDelete,
  className,
}: AgendaItemProps) {
  const t = useT();
  const zone = displayTimeZone ?? occurrence.timeZone;
  const foreignZone = !occurrence.allDay && occurrence.timeZone !== zone;
  const done = isOccurrenceDone(occurrence);
  const Icon = ICON_BY_NAME[occurrence.icon];
  const steps = stepsLabel(occurrence, t);
  const habitValue = habitValueLabel(occurrence);
  const label = agendaItemLabel({ occurrence, displayTimeZone: zone, sourceLabel, t });
  // No texto visível a hora também é a do usuário; o fuso do evento fica com a marca curta
  // ao lado (QA-2-09), para a hora e a posição na grade nunca discordarem.
  const visibleWhen = occurrence.allDay
    ? t('calendar.views.allDay')
    : t('calendar.views.timeRange', {
        start: timeInZone(occurrence.start, zone),
        end: timeInZone(occurrence.end, zone),
      }) + (foreignZone ? ` · ${shortZoneLabel(occurrence.timeZone)}` : '');

  const handleKeyDown = (event: KeyboardEvent<HTMLButtonElement>): void => {
    if (event.key === ' ' && onToggle !== undefined) {
      // Sem `preventDefault` o botão dispararia o clique (abrir) no `keyup`.
      event.preventDefault();
      onToggle(occurrence);
      return;
    }
    if (event.key === 'Delete' && onDelete !== undefined) {
      event.preventDefault();
      onDelete(occurrence);
    }
  };

  return (
    <button
      type="button"
      data-kind={occurrence.kind}
      data-icon={occurrence.icon}
      data-palette={occurrence.palette}
      data-area={AREA_BY_PALETTE[occurrence.palette]}
      data-done={done ? 'true' : undefined}
      data-foreign-zone={foreignZone ? 'true' : undefined}
      aria-label={label}
      aria-pressed={occurrence.kind === 'task' && onToggle !== undefined ? done : undefined}
      title={
        foreignZone ? t('calendar.views.foreignZone', { zone: occurrence.timeZone }) : undefined
      }
      onClick={() => {
        onOpen?.(occurrence);
      }}
      onKeyDown={handleKeyDown}
      className={cn(variant === 'chip' ? CHIP_CLASSES : ROW_CLASSES, className)}
    >
      <Icon aria-hidden="true" className={variant === 'chip' ? 'size-3' : 'size-4 text-ink-3'} />
      <span className={cn('shrink-0 tabular-nums', variant === 'row' && 'text-ink-2')}>
        {visibleWhen}
      </span>
      {/* 7.4: a nuvem discreta antes do título, sempre com o texto. O nome acessível do
          botão já leva "do Google" por `agendaItemLabel`; aqui é o indício visual. */}
      {isGoogleEvent(occurrence) ? <GoogleMirrorMark origin="google" className="shrink-0" /> : null}
      <span
        className={cn(
          'min-w-0 truncate',
          variant === 'row' && 'flex-1 font-medium',
          done && 'line-through opacity-70',
        )}
      >
        <bdi>{occurrence.title}</bdi>
      </span>
      {/* Fase 6, I2: o nome do projeto em texto ao lado do título; a cor sozinha não basta (2.7).
          O marcador de prazo/marco já tem o nome no título e não repete. */}
      {occurrence.meta.projectName === undefined || occurrence.kind === 'project' ? null : (
        <span
          data-project-name={occurrence.meta.projectId ?? ''}
          className={cn('shrink-0 text-xs text-ink-3', done && 'opacity-70')}
        >
          · <bdi>{occurrence.meta.projectName}</bdi>
        </span>
      )}
      {habitValue === null ? null : (
        <span
          className={cn(
            'shrink-0 tabular-nums',
            variant === 'row' ? 'text-sm text-ink-2' : 'text-2xs',
            done && 'opacity-70',
          )}
        >
          <bdi>{habitValue}</bdi>
        </span>
      )}
      {steps === null ? null : (
        <span className={cn('shrink-0 text-xs', variant === 'row' ? 'text-ink-3' : '')}>
          {steps}
        </span>
      )}
      {done ? (
        <Check
          aria-hidden="true"
          className={variant === 'chip' ? 'size-3 shrink-0' : 'size-4 shrink-0 text-success-ink'}
        />
      ) : null}
      {foreignZone ? <Globe aria-hidden="true" className="size-3 shrink-0 opacity-70" /> : null}
    </button>
  );
}

/**
 * Linha do vencimento com a ação de confirmar (fase 5, I1). Fica separada do `AgendaRow`
 * para que os hooks de escrita e navegação só existam quando há um vencimento na tela: o
 * chip, a tarefa e o evento continuam puros e testáveis sem provedores.
 *
 * "Pagar"/"Receber" confirma o lançamento previsto (`POST /finance/transactions/:id/clear`).
 * Quando a ocorrência da recorrência ainda é virtual, não há lançamento para efetivar: a ação
 * leva à recorrência, onde o valor pode ser conferido. Fatura não tem ação aqui — clicar nela
 * abre o cartão no mês do vencimento, onde o pagamento mora.
 */
function BillAgendaRow(props: AgendaItemProps) {
  const t = useT();
  const navigate = useNavigate();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const clear = useClearFinanceTransaction();
  const { occurrence, onOpen } = props;
  const meta = occurrence.meta;
  const income = meta.kind === 'income';
  const canPay = meta.billOrigin === 'planned' || meta.billOrigin === 'recurrence';

  const open = () => {
    const destination = billDestination(occurrence);
    if (destination === null) {
      onOpen?.(occurrence);
      return;
    }
    void navigate(destination);
  };

  const pay = () => {
    if (meta.billOrigin === 'planned' && meta.transactionId !== undefined) {
      clear.mutate(
        { id: meta.transactionId },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('finance.accountDetail.agenda.paid') });
          },
          onError: (error) => {
            notifyError(error, t('finance.accountDetail.agenda.clearFailed'));
          },
        },
      );
      return;
    }
    open();
  };

  return (
    <div className="flex min-w-0 items-stretch gap-1.5">
      <AgendaRow {...props} onOpen={open} className={cn('flex-1', props.className)} />
      {canPay ? (
        <Button
          size="sm"
          variant="secondary"
          className="shrink-0 self-center max-sm:min-h-11"
          loading={clear.isPending}
          aria-label={t(
            income
              ? 'finance.accountDetail.agenda.receiveLabel'
              : 'finance.accountDetail.agenda.payLabel',
            { description: occurrence.title },
          )}
          onClick={pay}
        >
          {income
            ? t('finance.accountDetail.agenda.receive')
            : t('finance.accountDetail.agenda.pay')}
        </Button>
      ) : null}
    </div>
  );
}
