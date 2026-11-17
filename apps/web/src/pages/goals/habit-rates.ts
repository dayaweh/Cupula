import type { HabitRate, HabitSeriesPoint } from '@cupula/contracts';

/*
 * Taxas do detalhe do hábito sem novas chamadas (REV-4-21).
 *
 * O detalhe pede **uma** estatística diária do ano (`bucket: 'day'`): calor, sequência e a
 * série de dias. As taxas de semana, mês e ano saem da mesma série — cada ponto diário já traz
 * `scheduled` e `done` calculados pelo servidor (4.1), então somar os dias de um recorte é a
 * mesma conta da `completionRate` para esse recorte, sem duplicar a regra de 2.5.
 *
 * O recorte só vale para série **diária**: um ponto semanal ou mensal cobre vários dias e não
 * pode ser somado como se fosse um dia.
 */

function coversPonto(point: HabitSeriesPoint, from: string, to: string): boolean {
  return point.from >= from && point.to <= to;
}

/**
 * Taxa de `from` a `to` numa série diária. Dias sem agendamento ficam fora dos dois lados,
 * como no servidor; sem nenhum dia agendado, a taxa é 0.
 */
export function rateOfDailySeries(
  series: readonly HabitSeriesPoint[],
  from: string,
  to: string,
): HabitRate {
  let scheduled = 0;
  let done = 0;
  for (const point of series) {
    if (!coversPonto(point, from, to)) continue;
    scheduled += point.scheduled;
    done += point.done;
  }
  return { scheduled, done, rate: scheduled === 0 ? 0 : done / scheduled };
}
