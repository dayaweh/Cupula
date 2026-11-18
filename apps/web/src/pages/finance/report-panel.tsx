import { Card } from '@cupula/ui';
import { useId, type ReactNode } from 'react';

/*
 * Moldura de um painel de relatório (contrato da fase 5, seções 2.8 e 7.3).
 *
 * Cada painel é uma região nomeada pelo próprio título — é o que permite ao leitor de tela
 * (e aos testes) distinguir os seis gráficos —, com o período escolhível em cima e o
 * conteúdo (gráfico + tabela equivalente) embaixo. O controla a tela que usa o painel.
 */

export interface ReportPanelProps {
  title: string;
  description: string;
  /** Controle de período do painel, alinhado ao título. */
  controls?: ReactNode;
  children: ReactNode;
}

export function ReportPanel({ title, description, controls, children }: ReportPanelProps) {
  const headingId = useId();
  return (
    <Card
      role="region"
      aria-labelledby={headingId}
      className="grid min-w-0 content-start gap-4"
      data-area="finance"
    >
      <header className="flex min-w-0 flex-wrap items-end justify-between gap-x-6 gap-y-3">
        <div className="grid min-w-0 gap-1.5">
          <h2 id={headingId} className="font-display text-xl font-medium text-ink">
            {title}
          </h2>
          <p className="max-w-[65ch] text-sm text-pretty text-ink-2">{description}</p>
        </div>
        {controls === undefined ? null : (
          <div className="flex min-w-0 flex-wrap items-end gap-2">{controls}</div>
        )}
      </header>
      {children}
    </Card>
  );
}
