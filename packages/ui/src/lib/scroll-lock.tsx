import { useLayoutEffect } from 'react';

let locks = 0;
let restore: (() => void) | null = null;

function lock(): void {
  locks += 1;
  if (locks > 1) return;
  const root = document.documentElement;
  const body = document.body;
  const gap = Math.max(0, window.innerWidth - root.clientWidth);
  const previous = { overflow: root.style.overflow, paddingRight: body.style.paddingRight };
  root.style.overflow = 'hidden';
  if (gap > 0) body.style.paddingRight = `${gap}px`;
  restore = () => {
    root.style.overflow = previous.overflow;
    body.style.paddingRight = previous.paddingRight;
  };
}

function unlock(): void {
  locks = Math.max(0, locks - 1);
  if (locks === 0 && restore) {
    restore();
    restore = null;
  }
}

export function ScrollLock(): null {
  useLayoutEffect(() => {
    lock();
    return unlock;
  }, []);
  return null;
}
