import { createHash } from 'node:crypto';

/**
 * Hash do conteúdo enviável de um evento (contrato da fase 3, 2.5 e 2.7).
 *
 * É o que decide "precisa enviar?" e o que impede o laço push ↔ pull: o mesmo conteúdo, nos
 * dois lados, produz o mesmo hash. O JSON é montado numa ordem fixa (nunca `JSON.stringify`
 * de um objeto vindo do banco), as listas são copiadas e `reminders` só entra quando não é
 * nulo — o evento com o padrão do calendário do Google não carrega lembretes.
 *
 * A descrição que entra aqui é a **já achatada** (`flattenHtml`); diferença só de formatação
 * de HTML não gera envio.
 */

/** Data do Google no hash: dia inteiro usa `date`; com hora usa `dateTime` + fuso. */
export interface SyncHashTime {
  readonly date: string | null;
  readonly dateTime: string | null;
  readonly timeZone: string | null;
}

/** O que vai ao Google e entra no hash. */
export interface SyncHashProjection {
  readonly summary: string;
  readonly description: string | null;
  readonly location: string | null;
  readonly start: SyncHashTime;
  readonly end: SyncHashTime;
  readonly status: string;
  readonly recurrence: readonly string[];
  readonly reminders: readonly number[] | null;
}

function canonicalTime(time: SyncHashTime): SyncHashTime {
  return { date: time.date, dateTime: time.dateTime, timeZone: time.timeZone };
}

/**
 * `sha256` em hexadecimal do JSON canônico de `SyncHashProjection`. Determinístico: dois
 * objetos com os mesmos valores dão o mesmo texto mesmo que tenham sido montados em ordens
 * diferentes.
 */
export function syncHash(projection: SyncHashProjection): string {
  const canonical = {
    summary: projection.summary,
    description: projection.description,
    location: projection.location,
    start: canonicalTime(projection.start),
    end: canonicalTime(projection.end),
    status: projection.status,
    recurrence: [...projection.recurrence],
    ...(projection.reminders === null ? {} : { reminders: [...projection.reminders] }),
  };
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex');
}
