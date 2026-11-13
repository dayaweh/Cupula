import type { ComponentProps } from 'react';

/** A marca: uma cúpula. Decorativa; o nome vem em texto ao lado. */
export function BrandMark(props: Omit<ComponentProps<'svg'>, 'children' | 'viewBox'>) {
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      focusable="false"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M4 17.500a8 8 0 0 1 16 0z" />
      <path d="M2.500 20.500h19" />
      <path d="M12 9.500V5.500" />
    </svg>
  );
}
