import type { ComponentProps } from 'react';
import { cn } from '../lib/cn.ts';

/*
 * Ilustrações dos estados vazios. Mesmo traço dos ícones (1,6, pontas
 * redondas), uma aguada na cor da área atual por trás e papel na frente.
 * São decorativas: o texto do estado vazio é que carrega o significado.
 */

type IllustrationProps = Omit<ComponentProps<'svg'>, 'children' | 'viewBox'>;

function Frame({ className, children, ...props }: ComponentProps<'svg'>) {
  return (
    <svg
      viewBox="0 0 160 120"
      aria-hidden="true"
      focusable="false"
      fill="none"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn('h-auto w-40', className)}
      {...props}
    >
      {children}
    </svg>
  );
}

/** Vazio genérico: uma folha em branco e um ramo que começa a brotar. */
export function EmptyIllustration(props: IllustrationProps) {
  return (
    <Frame {...props}>
      <path
        className="fill-area-soft"
        d="M27 68c-4-22 14-45 44-49 31-4 60 8 65 34 4 23-13 43-45 47-33 4-60-8-64-32z"
      />
      <g transform="rotate(-5 76 62)">
        <rect x="48" y="24" width="56" height="74" rx="7" className="fill-surface stroke-ink-3" />
        <path className="stroke-line-strong" d="M59 42h34M59 53h34M59 64h20" />
      </g>
      <path
        className="stroke-area-deep"
        d="M118 100c0-14 1-24 5-34M123 66c-9-1-13-7-13-14 8 0 13 5 13 14zM121 78c8 0 13-5 14-12-8-1-13 4-14 12z"
      />
      <path
        className="fill-area-mid"
        d="M122 40.500l1.800 3.700 3.700 1.800-3.700 1.800-1.800 3.700-1.800-3.700-3.700-1.800 3.700-1.800z"
      />
      <path className="stroke-ink-3" d="M30 100h100" />
    </Frame>
  );
}

/** Caixa de entrada vazia: a bandeja limpa, com um papel já arquivado. */
export function InboxIllustration(props: IllustrationProps) {
  return (
    <Frame {...props}>
      <path
        className="fill-area-soft"
        d="M24 62c-2-24 20-42 52-44 32-2 58 12 60 37 2 24-18 42-52 45-34 2-58-13-60-38z"
      />
      <path
        className="fill-surface stroke-ink-3"
        d="M44 62l12-26a6 6 0 0 1 5.500-3.500h37a6 6 0 0 1 5.500 3.500l12 26v24a6 6 0 0 1-6 6H50a6 6 0 0 1-6-6z"
      />
      <path
        className="fill-surface-2 stroke-ink-3"
        d="M44 62h22c1 6 6 10 14 10s13-4 14-10h22v24a6 6 0 0 1-6 6H50a6 6 0 0 1-6-6z"
      />
      <path className="stroke-line-strong" d="M64 44h32M61 52h38" />
      <path className="stroke-area-deep" d="M71 18.500l6 6 12-12" />
      <path className="stroke-area-mid" d="M128 30v8M124 34h8M30 38v6M27 41h6" />
    </Frame>
  );
}

/** Erro: a folha amassou e o fio se soltou. */
export function ErrorIllustration(props: IllustrationProps) {
  return (
    <Frame {...props}>
      <path
        className="fill-danger-soft"
        d="M26 64c-3-23 16-43 47-46 32-3 59 10 62 35 3 24-15 43-48 46-33 3-58-11-61-35z"
      />
      <g transform="rotate(4 80 62)">
        <path
          className="fill-surface stroke-ink-3"
          d="M53 31a7 7 0 0 1 7-7h28l19 19v48a7 7 0 0 1-7 7H60a7 7 0 0 1-7-7z"
        />
        <path className="fill-surface-2 stroke-ink-3" d="M88 24v12a7 7 0 0 0 7 7h12" />
        <path className="stroke-line-strong" d="M63 50l8 6-7 7 9 6-6 7 8 6" />
        <path className="stroke-danger-ink" d="M88 58v14" />
        <path className="stroke-danger-ink" strokeWidth="2.4" d="M88 80h.01" />
      </g>
      <path className="stroke-danger-mid" d="M124 28l8 8M132 28l-8 8" />
      <path className="stroke-ink-3" d="M30 102h100" />
    </Frame>
  );
}
