import type { Mood } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button } from '@cupula/ui';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { useJournalDay, useUpdateJournalDay } from '../../api/journal-hooks.ts';
import { isMood, MoodPicker } from './mood-picker.tsx';

const HIGHLIGHT_MAX = 280;

export interface JournalDayControlsProps {
  readonly day: string;
  readonly title: string;
}

export function JournalDayControls({ day, title }: JournalDayControlsProps) {
  const t = useT();
  const journal = useJournalDay(day);
  const update = useUpdateJournalDay();
  const value = isMood(journal.data?.mood) ? journal.data.mood : null;
  const starred = journal.data?.starred ?? false;
  const savedHighlight = journal.data?.highlight ?? '';
  const [draft, setDraft] = useState<{ readonly key: string; readonly value: string } | null>(null);
  const syncKey = `${day}\u0000${savedHighlight}`;
  const highlight = draft !== null && draft.key === syncKey ? draft.value : savedHighlight;

  const saveHighlight = (): void => {
    const next = highlight.trim();
    if (next === savedHighlight) return;
    update.mutate({ day, input: { highlight: next === '' ? null : next } });
  };

  return (
    <header className="grid min-w-0 gap-3">
      <h1 className="font-display text-3xl font-normal tracking-snug text-pretty text-ink sm:text-4xl">
        {title}
      </h1>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <MoodPicker
          value={value}
          onChange={(mood: Mood) => {
            update.mutate({ day, input: { mood } });
          }}
        />
        <Button
          variant={starred ? 'primary' : 'secondary'}
          size="sm"
          aria-pressed={starred}
          iconStart={<Star aria-hidden="true" className={starred ? 'fill-current' : undefined} />}
          onClick={() => {
            update.mutate({ day, input: { starred: !starred } });
          }}
        >
          {starred ? t('journal.day.unstar') : t('journal.day.star')}
        </Button>
      </div>

      <div className="grid gap-1.5">
        <label htmlFor="journal-highlight" className="text-sm font-medium text-ink-2">
          {t('journal.day.highlightLabel')}
        </label>
        <textarea
          id="journal-highlight"
          value={highlight}
          maxLength={HIGHLIGHT_MAX}
          rows={2}
          placeholder={t('journal.day.highlightPlaceholder')}
          onChange={(event) => {
            setDraft({ key: syncKey, value: event.target.value });
          }}
          onBlur={saveHighlight}
          className="min-h-16 w-full min-w-0 rounded-md border border-line bg-surface px-3 py-2 font-display text-lg italic text-ink placeholder:text-ink-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
        />
        <p className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink-3">
          <span>{t('journal.day.highlightHint')}</span>
          <span className="tabular-nums">
            {t('journal.day.highlightCount', { count: highlight.length })}
          </span>
        </p>
      </div>
    </header>
  );
}
