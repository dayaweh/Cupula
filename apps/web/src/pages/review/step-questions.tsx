import { LIMITS, type ReviewQuestion } from '@cupula/contracts';
import { formatNumber } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Textarea } from '@cupula/ui';
import { Star } from 'lucide-react';

export interface StepQuestionsProps {
  readonly questions: readonly ReviewQuestion[];
  readonly answers: Readonly<Record<string, string>>;
  readonly onChange: (id: string, value: string) => void;
}

export function StepQuestions({ questions, answers, onChange }: StepQuestionsProps) {
  const t = useT();

  return (
    <div className="grid gap-4">
      {questions.map((question) => {
        const value = answers[question.id] ?? '';
        const highlight = question.id === 'highlight';
        return (
          <label
            key={question.id}
            className={
              highlight
                ? 'grid gap-1.5 rounded-lg border border-area-mid bg-area-soft/40 p-3'
                : 'grid gap-1.5'
            }
          >
            <span className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-sm font-medium text-ink">{question.text}</span>
              {highlight ? (
                <Badge tone="warning" size="sm">
                  <Star aria-hidden="true" />
                  {t('review.step4.highlight')}
                </Badge>
              ) : null}
              <span className="text-2xs text-ink-3">
                {t('review.step4.counter', {
                  count: formatNumber(value.length),
                  max: formatNumber(LIMITS.reviewAnswer),
                })}
              </span>
            </span>
            <Textarea
              value={value}
              rows={3}
              maxLength={LIMITS.reviewAnswer}
              aria-label={question.text}
              className="min-h-[78px] resize-y"
              onChange={(event) => {
                onChange(question.id, event.target.value);
              }}
            />
          </label>
        );
      })}
    </div>
  );
}
