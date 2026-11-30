import { MOODS, type Mood } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Angry, Frown, Laugh, Meh, Smile, type LucideIcon } from 'lucide-react';
import { useRef } from 'react';

export const MOOD_ICONS: Readonly<Record<Mood, LucideIcon>> = {
  1: Angry,
  2: Frown,
  3: Meh,
  4: Smile,
  5: Laugh,
};

export function moodLabelKey(mood: Mood): MessageKey {
  return `journal.mood.${mood}` as MessageKey;
}

export function isMood(value: number | null | undefined): value is Mood {
  return value === 1 || value === 2 || value === 3 || value === 4 || value === 5;
}

export function MoodFace({
  mood,
  className,
}: {
  readonly mood: Mood;
  readonly className?: string | undefined;
}) {
  const Icon = MOOD_ICONS[mood];
  return <Icon aria-hidden="true" className={className} />;
}

export interface MoodPickerProps {
  readonly value: Mood | null;
  readonly onChange: (mood: Mood) => void;
  readonly disabled?: boolean;
}

export function MoodPicker({ value, onChange, disabled = false }: MoodPickerProps) {
  const t = useT();
  const inputs = useRef(new Map<Mood, HTMLInputElement>());

  const choose = (mood: Mood): void => {
    onChange(mood);
    inputs.current.get(mood)?.focus();
  };

  return (
    <div
      role="radiogroup"
      aria-label={t('journal.mood.label')}
      className="flex flex-wrap items-center gap-1.5"
      onKeyDown={(event) => {
        const focused =
          event.target instanceof HTMLInputElement ? Number(event.target.value) : null;
        const current = focused ?? value ?? 3;
        const next =
          event.key === 'ArrowRight' || event.key === 'ArrowDown'
            ? Math.min(5, current + 1)
            : event.key === 'ArrowLeft' || event.key === 'ArrowUp'
              ? Math.max(1, current - 1)
              : null;
        if (next === null) return;
        event.preventDefault();
        choose(next as Mood);
      }}
    >
      {MOODS.map((mood) => {
        const Icon = MOOD_ICONS[mood];
        return (
          <label
            key={mood}
            data-selected={value === mood ? 'true' : undefined}
            className="grid min-w-14 cursor-pointer place-items-center gap-0.5 rounded-md border border-transparent px-1.5 py-1 text-2xs text-ink-2 hover:bg-surface-2 data-[selected=true]:border-area-mid data-[selected=true]:bg-area-soft data-[selected=true]:text-area-deep has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus"
          >
            <input
              ref={(node) => {
                if (node === null) inputs.current.delete(mood);
                else inputs.current.set(mood, node);
              }}
              type="radio"
              name="journal-mood"
              value={mood}
              checked={value === mood}
              disabled={disabled}
              onChange={() => {
                onChange(mood);
              }}
              className="sr-only"
            />
            <Icon aria-hidden="true" className="size-6" />
            {t(moodLabelKey(mood))}
          </label>
        );
      })}
    </div>
  );
}
