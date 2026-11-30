import { MOODS, type Mood } from '@cupula/contracts';
import type { LucideIcon } from 'lucide-react';
import {
  FaceAngry,
  FaceGrinning,
  FaceNeutral,
  FaceSlightlyFrowning,
  FaceSlightlySmiling,
  Star,
} from 'lucide-react';
import { useT } from '@cupula/i18n/react';
import { Badge, RadioGroup, RadioGroupItem, cn, useToast } from '@cupula/ui';
import { Link } from 'react-router';
import type { KeyboardEvent } from 'react';
import { useJournalDay, useUpdateJournalDay } from '../../api/journal-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { formatDayLong, todayInZone } from '../goals/habit-date.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { useUserTimeZone } from './today-agenda.tsx';
import { HomeCardShell } from './home-card-shell.tsx';

const MOOD_ICONS: Record<Mood, LucideIcon> = {
  1: FaceAngry,
  2: FaceSlightlyFrowning,
  3: FaceNeutral,
  4: FaceSlightlySmiling,
  5: FaceGrinning,
};

const MOOD_KEYS = {
  1: 'home.journal.mood1',
  2: 'home.journal.mood2',
  3: 'home.journal.mood3',
  4: 'home.journal.mood4',
  5: 'home.journal.mood5',
} as const;

export function TodayJournal() {
  const t = useT();
  const timeZone = useUserTimeZone();
  const day = todayInZone(timeZone);
  const journal = useJournalDay(day);
  const update = useUpdateJournalDay();
  const { toast } = useToast();
  const notifyError = useErrorToast();

  const saveMood = (next: Mood) => {
    const previous = journal.data?.mood ?? null;
    update.mutate(
      { day, input: { mood: next } },
      {
        onSuccess: () => {
          toast({
            tone: 'success',
            title: t('home.journal.moodSaved'),
            action: {
              label: t('home.journal.moodUndo'),
              altText: t('home.journal.moodUndoAlt'),
              onClick: () => {
                update.mutate(
                  { day, input: { mood: previous } },
                  {
                    onSuccess: () => {
                      toast({ tone: 'success', title: t('home.journal.moodUndone') });
                    },
                    onError: (error) => {
                      notifyError(error, t('home.journal.moodUndoFailed'));
                    },
                  },
                );
              },
            },
          });
        },
        onError: (error) => {
          notifyError(error, t('home.journal.moodFailed'));
        },
      },
    );
  };

  const moveMood = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!['ArrowRight', 'ArrowDown', 'ArrowLeft', 'ArrowUp'].includes(event.key)) return;
    event.preventDefault();
    event.stopPropagation();
    const current = journal.data?.mood ?? null;
    const backwards = event.key === 'ArrowLeft' || event.key === 'ArrowUp';
    const index = current === null ? -1 : MOODS.indexOf(current as Mood);
    const nextIndex =
      index === -1
        ? backwards
          ? MOODS.length - 1
          : 0
        : (index + (backwards ? -1 : 1) + MOODS.length) % MOODS.length;
    const next = MOODS[nextIndex];
    if (next === undefined) return;
    saveMood(next);
    event.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[nextIndex]?.focus();
  };

  const toggleStar = () => {
    if (journal.data === undefined) return;
    update.mutate(
      { day, input: { starred: !journal.data.starred } },
      {
        onError: (error) => {
          notifyError(error, t('home.journal.starFailed'));
        },
      },
    );
  };

  if (journal.isPending) {
    return (
      <HomeCardShell
        id="diario"
        title={t('home.journal.title')}
        icon={<FaceSlightlySmiling aria-hidden="true" className="size-5" />}
        area="notes"
      >
        <LoadingRows label={t('home.journal.loading')} rows={2} />
      </HomeCardShell>
    );
  }

  if (journal.isError) {
    return (
      <HomeCardShell
        id="diario"
        title={t('home.journal.title')}
        icon={<FaceSlightlySmiling aria-hidden="true" className="size-5" />}
        area="notes"
      >
        <LoadError
          size="sm"
          title={t('home.journal.errorTitle')}
          error={journal.error}
          onRetry={() => {
            void journal.refetch();
          }}
        />
      </HomeCardShell>
    );
  }

  const record = journal.data;
  const mood = record.mood;

  return (
    <HomeCardShell
      id="diario"
      title={t('home.journal.title')}
      icon={<FaceSlightlySmiling aria-hidden="true" className="size-5" />}
      area="notes"
      meta={
        <Badge tone="neutral" size="sm">
          {t('home.journal.today')}
        </Badge>
      }
      footer={
        <Link
          to={`/diario/${day}`}
          className="inline-flex min-h-11 items-center rounded-sm text-sm font-medium text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action"
        >
          {t('home.journal.open')}
        </Link>
      }
    >
      <p className="text-sm text-ink-2">{formatDayLong(day, timeZone)}</p>

      <div className="grid gap-2">
        <RadioGroup
          aria-label={t('home.journal.moodLabel')}
          orientation="horizontal"
          className="grid-cols-5 gap-1.5"
          value={mood === null ? undefined : String(mood)}
          onKeyDownCapture={moveMood}
          onValueChange={(value) => {
            if (value === '') return;
            saveMood(Number(value) as Mood);
          }}
        >
          {MOODS.map((value) => {
            const Icon = MOOD_ICONS[value];
            const selected = mood === value;
            return (
              <label
                key={value}
                data-selected={selected ? 'true' : undefined}
                className={cn(
                  'grid cursor-pointer justify-items-center gap-1 rounded-md border border-line px-1 py-1.5 text-center text-2xs text-ink-2',
                  'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-action',
                  selected && 'border-notes-mid bg-notes-soft text-notes-ink',
                )}
              >
                <RadioGroupItem value={String(value)} className="sr-only" />
                <Icon aria-hidden="true" className="size-5" />
                <span>{t(MOOD_KEYS[value])}</span>
              </label>
            );
          })}
        </RadioGroup>

        <div className="flex items-start justify-between gap-2">
          {record.highlight === null ? (
            <span />
          ) : (
            <p className="min-w-0 flex-1 font-display text-md italic text-ink-2">
              <bdi>{record.highlight}</bdi>
            </p>
          )}
          <button
            type="button"
            aria-pressed={record.starred}
            aria-label={record.starred ? t('home.journal.starOff') : t('home.journal.starOn')}
            onClick={toggleStar}
            className={cn(
              'grid size-11 shrink-0 place-items-center rounded-md text-ink-3 transition-colors',
              'hover:bg-surface-2 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-action',
              record.starred && 'text-notes-ink',
            )}
          >
            <Star aria-hidden="true" className={cn('size-6', record.starred && 'fill-current')} />
          </button>
        </div>
      </div>
    </HomeCardShell>
  );
}
