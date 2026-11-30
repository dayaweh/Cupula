import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, useToast } from '@cupula/ui';
import { ImageDown } from 'lucide-react';
import { useState } from 'react';
import type { YearSummary } from '../../api/year.ts';
import { downloadBlob } from '../dreams/canvas/export-render.ts';
import {
  yearExportFileName,
  yearExportPlan,
  type YearExportKind,
  type YearExportNumberKey,
  type YearExportPlan,
} from './year-export-plan.ts';

interface DrawLabels {
  readonly title: string;
  readonly numbers: Readonly<Record<YearExportNumberKey, string>>;
  readonly footer: string;
}

function token(name: string, fallback: string): string {
  const value = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  return value === '' ? fallback : value;
}

function wrapText(
  context: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
): readonly string[] {
  const words = text.split(/\s+/).filter((word) => word.length > 0);
  const lines: string[] = [];
  let line = '';
  for (const word of words) {
    const next = line === '' ? word : `${line} ${word}`;
    if (line !== '' && context.measureText(next).width > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = next;
    }
  }
  if (line !== '') lines.push(line);
  return lines.slice(0, 4);
}

function drawPlan(
  context: CanvasRenderingContext2D,
  plan: YearExportPlan,
  labels: DrawLabels,
): void {
  const ink = token('--ink', 'currentColor');
  const ink2 = token('--ink-2', 'currentColor');
  const paper = token('--paper', 'transparent');
  const action = token('--action', 'currentColor');
  const width = plan.width;
  const height = plan.height;
  const margin = Math.round(width * 0.09);
  const contentWidth = width - margin * 2;

  context.save();
  context.fillStyle = paper;
  context.fillRect(0, 0, width, height);

  context.textBaseline = 'alphabetic';
  context.fillStyle = ink2;
  context.font = `500 ${String(Math.round(width * 0.022))}px sans-serif`;
  context.fillText(labels.title, margin, margin + width * 0.02);

  context.fillStyle = ink;
  context.font = `300 ${String(Math.round(width * 0.2))}px serif`;
  context.fillText(String(plan.year), margin, margin + width * 0.24);

  let cursor = margin + width * 0.29;
  if (plan.opening !== '') {
    context.fillStyle = ink2;
    context.font = `italic 400 ${String(Math.round(width * 0.035))}px serif`;
    for (const line of wrapText(context, plan.opening, contentWidth)) {
      context.fillText(line, margin, cursor);
      cursor += width * 0.05;
    }
    cursor += width * 0.02;
  }

  const columnWidth = contentWidth / 2;
  const numberSize = Math.round(width * 0.06);
  for (const [index, number] of plan.numbers.entries()) {
    const column = index % 2;
    const row = Math.floor(index / 2);
    const x = margin + column * columnWidth;
    const y = cursor + row * width * 0.12;
    context.fillStyle = ink;
    context.font = `300 ${String(numberSize)}px serif`;
    context.fillText(formatNumber(number.value), x, y);
    context.fillStyle = ink2;
    context.font = `400 ${String(Math.round(width * 0.019))}px sans-serif`;
    context.fillText(labels.numbers[number.key], x, y + width * 0.028);
  }

  cursor += 4 * width * 0.12 + width * 0.02;

  const barWidth = contentWidth / 12 - width * 0.012;
  const barMax = width * 0.14;
  for (const [index, value] of plan.monthly.entries()) {
    if (value === null) continue;
    const barHeight = (value / 5) * barMax;
    context.fillStyle = action;
    context.fillRect(
      margin + index * (barWidth + width * 0.012),
      cursor + barMax - barHeight,
      barWidth,
      barHeight,
    );
  }
  cursor += barMax + width * 0.05;

  context.fillStyle = ink;
  const highlightSize = Math.round(width * (plan.kind === 'story' ? 0.026 : 0.03));
  context.font = `italic 400 ${String(highlightSize)}px serif`;
  for (const highlight of plan.highlights) {
    context.fillStyle = ink2;
    context.font = `500 ${String(Math.round(width * 0.017))}px sans-serif`;
    context.fillText(highlight.day, margin, cursor);
    cursor += width * 0.026;
    context.fillStyle = ink;
    context.font = `italic 400 ${String(highlightSize)}px serif`;
    for (const line of wrapText(context, highlight.text, contentWidth)) {
      context.fillText(line, margin, cursor);
      cursor += highlightSize * 1.35;
    }
    cursor += width * 0.02;
  }

  context.fillStyle = ink2;
  context.font = `400 ${String(Math.round(width * 0.018))}px sans-serif`;
  context.fillText(labels.footer, margin, height - margin * 0.6);
  context.restore();
}

export function exportYearImage(plan: YearExportPlan, labels: DrawLabels): string {
  const canvas = document.createElement('canvas');
  canvas.width = plan.width;
  canvas.height = plan.height;
  const context = canvas.getContext('2d');
  if (context === null) throw new Error('Canvas indisponível');
  drawPlan(context, plan, labels);
  canvas.toBlob((blob) => {
    if (blob === null) return;
    downloadBlob(blob, yearExportFileName(plan.year, plan.kind));
  }, 'image/png');
  return yearExportFileName(plan.year, plan.kind);
}

export interface YearExportProps {
  summary: YearSummary;
  opening: string;
}

export function YearExport({ summary, opening }: YearExportProps) {
  const t = useT();
  const { toast } = useToast();
  const [open, setOpen] = useState(false);
  const labels: DrawLabels = {
    title: t('year.export.cardTitle'),
    numbers: {
      tasks: t('year.export.numbers.tasks'),
      journalDays: t('year.export.numbers.journalDays'),
      reviews: t('year.export.numbers.reviews'),
      notes: t('year.export.numbers.notes'),
      dreams: t('year.export.numbers.dreams'),
      trips: t('year.export.numbers.trips'),
      goals: t('year.export.numbers.goals'),
      habits: t('year.export.numbers.habits'),
    },
    footer: t('year.export.footer'),
  };

  const run = (kind: YearExportKind) => {
    try {
      exportYearImage(yearExportPlan(summary, opening, kind), labels);
      setOpen(false);
      toast({ tone: 'success', title: t('year.export.done') });
    } catch {
      toast({ tone: 'danger', title: t('year.export.failed') });
    }
  };

  return (
    <div className="grid justify-items-start gap-2 sm:justify-items-end">
      <Button
        variant="secondary"
        iconStart={<ImageDown aria-hidden="true" />}
        aria-expanded={open}
        onClick={() => {
          setOpen(!open);
        }}
      >
        {t('year.export.button')}
      </Button>
      {open ? (
        <div
          role="group"
          aria-label={t('year.export.title')}
          className="grid gap-2 rounded-lg border border-line bg-surface p-3 shadow-card"
        >
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              run('story');
            }}
          >
            {t('year.export.story')}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => {
              run('square');
            }}
          >
            {t('year.export.square')}
          </Button>
        </div>
      ) : null}
      <p className="text-sm text-ink-3">{t('year.export.hint')}</p>
    </div>
  );
}
