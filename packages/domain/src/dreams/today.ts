import { daysBetween } from '../calendar-time.ts';

const EPOCH_DAY = '1970-01-01';

export interface DreamDayCandidate {
  readonly id: string;
  readonly userId: string;
}

function hashText(value: string): number {
  let hash = 0x811c9dc5;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash;
}

function compareIds(left: string, right: string): number {
  if (left < right) {
    return -1;
  }
  if (left > right) {
    return 1;
  }
  return 0;
}

export function dreamOfDay<T extends DreamDayCandidate>(
  candidates: readonly T[],
  day: string,
): T | null {
  if (candidates.length === 0) {
    return null;
  }
  const ordered = [...candidates].sort((left, right) => compareIds(left.id, right.id));
  const owner = ordered[0]?.userId ?? '';
  const offset = hashText(owner);
  const dayNumber = daysBetween(EPOCH_DAY, day);
  const size = ordered.length;
  const index = (((dayNumber + offset) % size) + size) % size;
  return ordered[index] ?? null;
}
