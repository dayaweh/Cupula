const MINUTE_MS = 60_000;
const DAY_MS = 24 * 60 * MINUTE_MS;

function pad(value: number, size = 2): string {
  return String(value).padStart(size, '0');
}

/** Carimbo para nome de pasta: `AAAAMMDD-HHMMSS` em UTC. */
export function folderStamp(now: number): string {
  const date = new Date(now);
  return (
    `${pad(date.getUTCFullYear(), 4)}${pad(date.getUTCMonth() + 1)}${pad(date.getUTCDate())}` +
    `-${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}`
  );
}

/** Diferença, em ms, entre a hora local do fuso e o UTC naquele instante. */
function zoneOffsetMs(instant: number, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(instant));
  const read = (type: Intl.DateTimeFormatPartTypes): number =>
    Number(parts.find((part) => part.type === type)?.value ?? '0');
  const localAsUtc = Date.UTC(
    read('year'),
    read('month') - 1,
    read('day'),
    read('hour'),
    read('minute'),
    read('second'),
  );
  return localAsUtc - Math.floor(instant / 1000) * 1000;
}

function safeOffsetMs(instant: number, timeZone: string): number {
  try {
    return zoneOffsetMs(instant, timeZone);
  } catch {
    // Fuso desconhecido no banco não pode parar o agendador: cai para UTC.
    return 0;
  }
}

/** Minuto do dia no relógio do fuso, para conferir se o instante caiu na hora pedida. */
function localMinuteOfDay(instant: number, timeZone: string): number {
  const local = instant + safeOffsetMs(instant, timeZone);
  return ((local % DAY_MS) + DAY_MS) % DAY_MS;
}

/**
 * Instante em que o relógio do fuso salta para a frente e o horário pedido deixa de
 * existir. Devolve o primeiro instante válido depois do buraco (03:00 no exemplo das
 * 02:30 em Nova York), ou nulo se não houver transição por perto.
 */
function gapEnd(wallTarget: number, timeZone: string): number | null {
  const before = safeOffsetMs(wallTarget - DAY_MS / 2, timeZone);
  let low = wallTarget - DAY_MS / 2;
  let high = wallTarget + DAY_MS / 2;
  if (safeOffsetMs(high, timeZone) === before) {
    return null;
  }
  while (high - low > MINUTE_MS) {
    const middle = low + Math.floor((high - low) / 2 / MINUTE_MS) * MINUTE_MS;
    if (safeOffsetMs(middle, timeZone) === before) {
      low = middle;
    } else {
      high = middle;
    }
  }
  return high;
}

/**
 * Próximo instante, depois de `now`, em que o relógio do fuso marca `HH:MM`.
 * Se a hora não existir no dia (adiantamento do horário de verão), usa o primeiro
 * instante válido depois dela em vez de pular o dia (REV-0-19).
 */
export function nextTimeOfDay(now: number, time: string, timeZone: string): number {
  const [hourText, minuteText] = time.split(':');
  const minutesOfDay = Number(hourText) * 60 + Number(minuteText);
  const offset = safeOffsetMs(now, timeZone);
  const localNow = now + offset;
  let localTarget = Math.floor(localNow / DAY_MS) * DAY_MS + minutesOfDay * MINUTE_MS;
  if (localTarget <= localNow) {
    localTarget += DAY_MS;
  }
  // O deslocamento pode mudar até lá (horário de verão): refaz a conta com o do destino.
  const target = localTarget - safeOffsetMs(localTarget - offset, timeZone);
  if (localMinuteOfDay(target, timeZone) === minutesOfDay * MINUTE_MS) {
    return target > now ? target : target + DAY_MS;
  }
  // O relógio pulou a hora pedida: agenda no fim do buraco, não no dia seguinte.
  const shifted = gapEnd(localTarget, timeZone);
  if (shifted !== null && shifted > now) {
    return shifted;
  }
  return target > now ? target : target + DAY_MS;
}
