import type { ReviewQuestion, Settings } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Field, IconButton, Input, Select, Switch, Textarea, useToast } from '@cupula/ui';
import { Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { usePatchSettings } from '../../api/hooks.ts';
import { SettingsCard } from './parts.tsx';

const WEEKDAYS = [0, 1, 2, 3, 4, 5, 6] as const;

const WEEKDAY_LABELS = {
  0: 'settings.review.weekdays.0',
  1: 'settings.review.weekdays.1',
  2: 'settings.review.weekdays.2',
  3: 'settings.review.weekdays.3',
  4: 'settings.review.weekdays.4',
  5: 'settings.review.weekdays.5',
  6: 'settings.review.weekdays.6',
} as const satisfies Record<number, MessageKey>;

function QuestionRow({
  question,
  index,
  disabled,
  onRename,
  onRemove,
}: {
  question: ReviewQuestion;
  index: number;
  disabled: boolean;
  onRename: (text: string) => void;
  onRemove: () => void;
}) {
  const t = useT();
  const [value, setValue] = useState(question.text);
  const label = t('settings.review.question', { index: index + 1 });
  return (
    <li className="flex items-start gap-2">
      <Field
        label={label}
        hint={question.id === 'highlight' ? t('settings.review.highlightLocked') : undefined}
        className="min-w-0 flex-1"
      >
        <Textarea
          rows={1}
          value={value}
          maxLength={120}
          disabled={disabled}
          onChange={(event) => {
            setValue(event.target.value);
          }}
          onBlur={() => {
            const text = value.trim();
            if (text === '' || text === question.text) {
              setValue(question.text);
              return;
            }
            onRename(text);
          }}
        />
      </Field>
      {question.id === 'highlight' ? null : (
        <IconButton
          size="sm"
          className="mt-7"
          label={t('settings.review.removeQuestion', { question: question.text })}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 aria-hidden="true" />
        </IconButton>
      )}
    </li>
  );
}

export function ReviewSection({ settings }: { settings: Settings }) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const patch = usePatchSettings();
  const reminder = settings.review.reminder;
  const questions = settings.review.questions;
  const atLimit = questions.length >= 8;

  const saveReminder = (enabled: boolean, weekday: number, time: string) => {
    patch.mutate(
      { review: { reminder: { enabled, weekday, time } } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('settings.review.saved') });
        },
        onError: (error) => {
          notifyError(error, t('settings.review.failed'));
        },
      },
    );
  };

  const saveQuestions = (next: ReviewQuestion[]) => {
    patch.mutate(
      { review: { questions: next } },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('settings.review.saved') });
        },
        onError: (error) => {
          notifyError(error, t('settings.review.failed'));
        },
      },
    );
  };

  const rename = (id: string, text: string) => {
    saveQuestions(questions.map((item) => (item.id === id ? { ...item, text } : item)));
  };

  const remove = (id: string) => {
    saveQuestions(questions.filter((item) => item.id !== id));
  };

  const add = () => {
    if (atLimit) return;
    let number = questions.length + 1;
    let id = `custom_${String(number)}`;
    while (questions.some((item) => item.id === id)) {
      number += 1;
      id = `custom_${String(number)}`;
    }
    saveQuestions([...questions, { id, text: t('settings.review.newQuestion') }]);
  };

  return (
    <SettingsCard title={t('settings.review.title')} description={t('settings.review.description')}>
      <div className="grid gap-5">
        <div className="grid gap-3">
          <div className="flex items-center gap-3">
            <Switch
              checked={reminder.enabled}
              aria-label={t('settings.review.reminder')}
              disabled={patch.isPending}
              onCheckedChange={(checked) => {
                saveReminder(checked, reminder.weekday, reminder.time);
              }}
            />
            <span className="text-md text-ink">{t('settings.review.reminder')}</span>
          </div>
          <p className="text-sm text-pretty text-ink-3">{t('settings.review.reminderHelp')}</p>
          <div className="flex flex-wrap gap-3">
            <Field label={t('settings.review.weekday')} className="w-full max-w-48">
              <Select
                value={String(reminder.weekday)}
                disabled={patch.isPending}
                onChange={(event) => {
                  saveReminder(reminder.enabled, Number(event.target.value), reminder.time);
                }}
              >
                {WEEKDAYS.map((weekday) => (
                  <option key={weekday} value={String(weekday)}>
                    {t(WEEKDAY_LABELS[weekday])}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label={t('settings.review.time')} className="w-full max-w-40">
              <Input
                type="time"
                value={reminder.time}
                disabled={patch.isPending}
                onChange={(event) => {
                  if (event.target.value === '') return;
                  saveReminder(reminder.enabled, reminder.weekday, event.target.value);
                }}
              />
            </Field>
          </div>
        </div>

        <div className="grid gap-3">
          <div className="grid gap-0.5">
            <h4 className="text-md font-medium text-ink">{t('settings.review.questions')}</h4>
            <p className="text-sm text-pretty text-ink-3">{t('settings.review.questionsHelp')}</p>
          </div>
          <ul aria-label={t('settings.review.questions')} className="grid gap-3">
            {questions.map((question, index) => (
              <QuestionRow
                key={`${question.id}-${question.text}`}
                question={question}
                index={index}
                disabled={patch.isPending}
                onRename={(text) => {
                  rename(question.id, text);
                }}
                onRemove={() => {
                  remove(question.id);
                }}
              />
            ))}
          </ul>
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="secondary"
              size="sm"
              iconStart={<Plus aria-hidden="true" />}
              disabled={atLimit || patch.isPending}
              onClick={add}
            >
              {t('settings.review.addQuestion')}
            </Button>
            {atLimit ? <p className="text-sm text-ink-3">{t('settings.review.limit')}</p> : null}
          </div>
        </div>
      </div>
    </SettingsCard>
  );
}
