import { addDays, dayStartMs } from '../calendar-time.ts';

/** Limites de um dia local: `start` inclusivo e `end` exclusivo, em UTC ms. */
export interface DayBounds {
  readonly start: number;
  readonly end: number;
}

/**
 * Limites do dia local com memória por dia. `dayStartMs` resolve o fuso (e o horário de verão)
 * pelo `Intl` a cada chamada; uma agenda de 62 dias com milhares de itens sobre as mesmas
 * datas pediria a mesma conversão milhares de vezes. O cache é por consulta: o fuso é fixo
 * nela, então dois itens do mesmo dia têm os mesmos limites.
 */
export function createDayBounds(timeZone: string): (day: string) => DayBounds {
  const days = new Map<string, DayBounds>();
  return (day) => {
    const cached = days.get(day);
    if (cached !== undefined) {
      return cached;
    }
    const bounds: DayBounds = {
      start: dayStartMs(day, timeZone),
      end: dayStartMs(addDays(day, 1), timeZone),
    };
    days.set(day, bounds);
    return bounds;
  };
}
