import type { DreamLinkTarget, DreamRealizedSuggestion, DreamStatus } from '@cupula/contracts';

export interface DreamLinkCandidate {
  readonly targetType: DreamLinkTarget;
  readonly targetId: string;
  readonly suggestionDismissedAt: number | null;
}

export interface DreamLinkReading {
  readonly targetType: DreamLinkTarget;
  readonly targetId: string;
  readonly title: string;
  readonly fulfilled: boolean;
}

function readingKey(targetType: DreamLinkTarget, targetId: string): string {
  return `${targetType}:${targetId}`;
}

export function afterLink(status: DreamStatus): DreamStatus {
  return status === 'dreaming' ? 'on_the_way' : status;
}

export function afterUnrealize(hasLinks: boolean): DreamStatus {
  return hasLinks ? 'on_the_way' : 'dreaming';
}

export function realizedSuggestion(
  dream: { readonly status: DreamStatus },
  links: readonly DreamLinkCandidate[],
  readings: readonly DreamLinkReading[],
): DreamRealizedSuggestion | null {
  if (dream.status === 'realized') {
    return null;
  }
  const fulfilled = new Map<string, DreamLinkReading>();
  for (const reading of readings) {
    if (reading.fulfilled) {
      fulfilled.set(readingKey(reading.targetType, reading.targetId), reading);
    }
  }
  for (const link of links) {
    if (link.suggestionDismissedAt !== null) {
      continue;
    }
    const reading = fulfilled.get(readingKey(link.targetType, link.targetId));
    if (reading !== undefined) {
      return {
        targetType: reading.targetType,
        targetId: reading.targetId,
        title: reading.title,
      };
    }
  }
  return null;
}
