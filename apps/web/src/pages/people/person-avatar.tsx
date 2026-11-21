import { cn } from '@cupula/ui';
import { useState } from 'react';
import { personPhotoSrc } from './people-format.ts';

const sizes = {
  sm: 'size-7 text-2xs',
  md: 'size-9 text-sm',
  lg: 'size-12 text-base',
  xl: 'size-16 text-xl',
} as const;

function initialsOf(name: string): string {
  const words = name.trim().split(/\s+/).filter(Boolean);
  const first = words[0]?.[0] ?? '';
  const last = words.length > 1 ? (words[words.length - 1]?.[0] ?? '') : '';
  return (first + last).toLocaleUpperCase('pt-BR');
}

export interface PersonAvatarProps {
  readonly name: string;
  readonly photoFileId: string | null;
  readonly size?: 'sm' | 'md' | 'lg' | 'xl';
  readonly className?: string;
}

export function PersonAvatar({ name, photoFileId, size = 'md', className }: PersonAvatarProps) {
  const src = personPhotoSrc(photoFileId);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  const base = cn(
    'relative inline-flex shrink-0 overflow-hidden rounded-full bg-area-soft font-semibold text-area-deep select-none',
    sizes[size],
    className,
  );

  if (src !== undefined && failedSrc !== src) {
    return (
      <span className={base}>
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
    <span role="img" aria-label={name} className={cn(base, 'grid place-items-center')}>
      <span aria-hidden="true">{initialsOf(name)}</span>
    </span>
  );
}
