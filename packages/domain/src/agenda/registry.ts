import { AGENDA_SOURCE_IDS, CALENDAR_PALETTES } from '@cupula/contracts';
import type {
  AgendaIconName,
  AgendaOccurrence,
  AgendaSource,
  AgendaSourceId,
  CalendarPalette,
} from '@cupula/contracts';
import type { Ctx } from '../ctx.ts';
import { ValidationError } from '../errors.ts';
import type { RecurrenceWork } from '../recurrence.ts';

/**
 * Registro das fontes do feed da agenda (contrato da fase 2, seções 2.7, 4.6 e 5.1).
 *
 * Cada área registra um `AgendaProvider`, no mesmo padrão do `EntityRegistry`: o tipo é o
 * `AgendaSourceId` e registrar duas vezes é erro de construção, não de requisição. O feed é
 * o **único** caminho para "o que tem neste intervalo" — nenhuma tela junta fontes por conta
 * própria —, então uma área nova entra com um arquivo de provedor e uma linha de registro,
 * sem tocar no serviço (I11).
 *
 * O provedor não recebe consulta livre: só as tabelas da fonte dele, o usuário do `ctx`, o
 * intervalo já validado e o orçamento de itens. Ele não pagina, não ordena entre fontes e não
 * formata texto: isso é do serviço.
 */

/** Intervalo de uma consulta ao feed, em UTC ms; `from` é inclusivo e `to` é exclusivo. */
export interface AgendaRange {
  readonly from: number;
  readonly to: number;
}

/**
 * Orçamento da fonte nesta consulta (6.4): quantos itens ela pode devolver e quantos ainda
 * cabem no total da consulta. Devolver `limit + 1` itens é a sonda de truncamento — o
 * serviço corta o excedente e marca `truncated`, e o provedor não precisa saber se existe
 * um item a mais depois do orçamento.
 *
 * `work` é o mesmo desenho para **trabalho** (SEG-2-01): candidatos de expansão que a fonte
 * ainda pode percorrer. Quem distribui é o `AgendaService`, que reserva uma fatia por fonte e
 * marca `truncated` quando alguma estoura. O provedor só repassa o objeto a `expandSeries`.
 */
export interface AgendaBudget {
  /** Teto desta fonte (400 por fonte, 6.4). */
  readonly limit: number;
  /** Teto do total da consulta, já descontado o que as fontes anteriores devolveram. */
  readonly remaining: number;
  /** Fatia do orçamento agregado de iterações da consulta (SEG-2-01). */
  readonly work: RecurrenceWork;
}

/**
 * Orçamento agregado de candidatos por consulta ao feed (SEG-2-01, item 2 da correção).
 *
 * O teto de itens corta a lista, não o trabalho: 400 séries `FREQ=DAILY` de 1970 na janela de
 * 62 dias percorrem ~24 800 candidatos (~1,5 s) para entregar 100 itens. Com 1 500 candidatos
 * a consulta com uma fonte só fica em ~125 ms e a com as quatro em ~100 ms; o que sobra vira
 * `truncated: true`. O valor cobre a página normal com folga: a página cheia de 1 000 itens
 * custa 1 candidato por ocorrência única ou alguns por série curta.
 */
export const AGENDA_ITERATION_BUDGET = 1_500;

/**
 * Piso de candidatos reservado a cada fonte que ainda vai rodar (SEG-2-01). A fonte da vez
 * pode usar o orçamento inteiro menos essa reserva, então um calendário só de eventos diários
 * não é cortado por fontes vazias; e uma fonte patológica não deixa as seguintes sem trabalho.
 */
export const AGENDA_MIN_SOURCE_ITERATIONS = 100;

/** Uma fonte do feed. O contrato de `AgendaOccurrence` é fechado e comum a todas (5.1). */
export interface AgendaProvider {
  readonly id: AgendaSourceId;
  /** Rótulo curto da fonte em `GET /agenda/sources` (5.1). A tela prefere o texto do i18n. */
  readonly label: string;
  /** Identidade visual da fonte, usada na barra lateral e em `GET /agenda/sources`. */
  readonly palettes: readonly CalendarPalette[];
  readonly icon: AgendaIconName;
  expand(ctx: Ctx, range: AgendaRange, budget: AgendaBudget): AgendaOccurrence[];
}

/**
 * Ordem canônica do feed (4.6 e 5.1): início crescente, id como desempate e, para duas
 * ocorrências da mesma entidade no mesmo instante, `occurrenceAt` e `kind`. É a ordem que
 * o serviço aplica na junção e que cada provedor aplica antes de cortar no orçamento — sem
 * isso o corte pegaria itens na ordem de varredura do banco, não na ordem da grade.
 */
export function compareAgendaOccurrences(left: AgendaOccurrence, right: AgendaOccurrence): number {
  if (left.start !== right.start) {
    return left.start - right.start;
  }
  if (left.id !== right.id) {
    return left.id < right.id ? -1 : 1;
  }
  if (left.occurrenceAt !== right.occurrenceAt) {
    return left.occurrenceAt - right.occurrenceAt;
  }
  if (left.kind === right.kind) {
    return 0;
  }
  return left.kind < right.kind ? -1 : 1;
}

function isAgendaSourceId(value: string): value is AgendaSourceId {
  return AGENDA_SOURCE_IDS.some((id) => id === value);
}

function isCalendarPalette(value: CalendarPalette): boolean {
  return CALENDAR_PALETTES.some((palette) => palette === value);
}

/** Registro `AgendaSourceId → provedor`. Fonte desconhecida é erro de validação (400). */
export class AgendaRegistry {
  readonly #providers = new Map<AgendaSourceId, AgendaProvider>();

  register(provider: AgendaProvider): void {
    if (this.#providers.has(provider.id)) {
      throw new Error(`Fonte de agenda registrada duas vezes: ${provider.id}`);
    }
    if (provider.label.trim().length === 0) {
      throw new Error(`Fonte de agenda sem rótulo: ${provider.id}`);
    }
    if (provider.palettes.length === 0) {
      throw new Error(`Fonte de agenda sem paleta: ${provider.id}`);
    }
    for (const palette of provider.palettes) {
      if (!isCalendarPalette(palette)) {
        throw new Error(`Fonte de agenda com paleta desconhecida: ${provider.id}`);
      }
    }
    this.#providers.set(provider.id, provider);
  }

  find(id: string): AgendaProvider | undefined {
    return isAgendaSourceId(id) ? this.#providers.get(id) : undefined;
  }

  /** Provedor registrado; id fora da lista fechada também é "desconhecido". */
  get(id: string): AgendaProvider {
    const provider = this.find(id);
    if (provider === undefined) {
      throw new ValidationError('Fonte de agenda desconhecida.');
    }
    return provider;
  }

  has(id: string): boolean {
    return this.find(id) !== undefined;
  }

  /** Fontes na ordem de registro: é a ordem que `GET /agenda/sources` devolve. */
  list(): readonly AgendaProvider[] {
    return [...this.#providers.values()];
  }

  ids(): AgendaSourceId[] {
    return [...this.#providers.keys()];
  }

  /** Identidade visual das fontes registradas (`GET /agenda/sources`, 5.1). */
  sources(): AgendaSource[] {
    return this.list().map((provider) => ({
      id: provider.id,
      label: provider.label,
      icon: provider.icon,
      palettes: [...provider.palettes],
    }));
  }
}
