import { Plane } from 'lucide-react';
import { useState } from 'react';
import { API_PREFIX } from '../../api/client.ts';
import { cn } from '@cupula/ui';

export function tripCoverSrc(coverFileId: string | null): string | undefined {
  if (coverFileId === null) return undefined;
  return `${API_PREFIX}/files/${encodeURIComponent(coverFileId)}`;
}

export interface TripCoverProps {
  readonly name: string;
  readonly coverFileId: string | null;
  readonly size?: 'card' | 'header';
  readonly className?: string;
}

const sizeClass = {
  card: 'h-36',
  header: 'h-44 sm:h-56',
} as const;

export function TripCover({ name, coverFileId, size = 'card', className }: TripCoverProps) {
  const src = tripCoverSrc(coverFileId);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  if (src !== undefined && failedSrc !== src) {
    return (
      <span className={cn('block overflow-hidden bg-surface-3', sizeClass[size], className)}>
        <img
          src={src}
          alt={name}
          className="size-full object-cover"
          onError={() => {
            setFailedSrc(src);
          }}
        />
      </span>
    );
  }

  return (
    <span
      aria-hidden="true"
      className={cn(
        'relative grid place-items-center overflow-hidden bg-area-soft text-area-deep',
        sizeClass[size],
        className,
      )}
    >
      <Plane className="size-10 opacity-60" />
    </span>
  );
}
