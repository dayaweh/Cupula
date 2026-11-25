import type { DreamProgress as DreamProgressData } from '@cupula/contracts';

export interface DreamProgressProps {
  readonly progress: DreamProgressData;
}

export function DreamProgress({ progress }: DreamProgressProps) {
  return (
    <p className="text-sm text-ink-2">
      <bdi>{progress.label}</bdi>
    </p>
  );
}
