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

/** Próximo instante, depois de `now`, em que o relógio do fuso marca `HH:MM`. */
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
  return target > now ? target : target + DAY_MS;
}
