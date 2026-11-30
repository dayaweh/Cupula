import { Card, CardHeader, CardTitle, cn } from '@cupula/ui';
import type { ReactNode } from 'react';

export interface HomeCardShellProps {
  readonly id: string;
  readonly title: string;
  readonly icon: ReactNode;
  readonly area: string;
  readonly meta?: ReactNode;
  readonly children: ReactNode;
  readonly footer?: ReactNode;
  readonly className?: string;
}

export function HomeCardShell({
  id,
  title,
  icon,
  area,
  meta,
  children,
  footer,
  className,
}: HomeCardShellProps) {
  const titleId = `inicio-${id}-titulo`;
  return (
    <Card
      padding="lg"
      role="region"
      aria-labelledby={titleId}
      data-area={area}
      className={cn('grid min-w-0 gap-3 content-start', className)}
    >
      <CardHeader className="mb-0">
        <span
          aria-hidden="true"
          className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep"
        >
          {icon}
        </span>
        <CardTitle id={titleId}>{title}</CardTitle>
        {meta}
      </CardHeader>
      {children}
      {footer === undefined ? null : (
        <div className="mt-auto border-t border-line pt-3">{footer}</div>
      )}
    </Card>
  );
}
