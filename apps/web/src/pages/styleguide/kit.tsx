import { useDensity, useTheme, cn } from '@cupula/ui';
import { useLayoutEffect, useState, type ReactNode } from 'react';

export function Section({
  id,
  title,
  intro,
  children,
}: {
  id: string;
  title: string;
  intro?: string;
  children: ReactNode;
}) {
  return (
    <section
      id={id}
      aria-labelledby={`${id}-titulo`}
      className="grid scroll-mt-20 gap-6 border-t border-line py-10"
    >
      <div className="grid gap-1.5">
        <h2 id={`${id}-titulo`} className="font-display text-2xl font-medium text-ink">
          {title}
        </h2>
        {intro ? <p className="max-w-[68ch] text-md text-pretty text-ink-2">{intro}</p> : null}
      </div>
      {children}
    </section>
  );
}

export function Demo({
  title,
  children,
  className,
}: {
  title?: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className="grid min-w-0 gap-3">
      {title ? <h3 className="text-sm font-medium text-ink-3">{title}</h3> : null}
      <div className={cn('flex min-w-0 flex-wrap items-center gap-3', className)}>{children}</div>
    </div>
  );
}

export function useTokenValues(names: readonly string[]): (name: string) => string {
  const { resolved } = useTheme();
  const { density } = useDensity();
  const [values, setValues] = useState<ReadonlyMap<string, string>>(new Map());
  const key = names.join(' ');

  useLayoutEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const style = window.getComputedStyle(document.documentElement);
      setValues(
        new Map(key.split(' ').map((name) => [name, style.getPropertyValue(name).trim()] as const)),
      );
    });
    return () => {
      window.cancelAnimationFrame(frame);
    };
  }, [key, resolved, density]);

  return (name) => values.get(name) ?? '';
}

export function TokenLabel({
  name,
  value,
  fallback,
}: {
  name: string;
  value: string;
  fallback: string;
}) {
  return (
    <div className="grid min-w-0 gap-0.5 font-mono text-2xs leading-snug">
      <span className="wrap-anywhere text-ink">{name}</span>
      <span className="break-words text-ink-3">{value === '' ? fallback : value}</span>
    </div>
  );
}
