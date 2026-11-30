import { useT } from '@cupula/i18n/react';
import type { NoteEditorInsertRequest } from '@cupula/editor';
import { Button, Card } from '@cupula/ui';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useOpenJournalDay } from '../../api/journal-hooks.ts';
import { isDayKey, todayInZone } from '../goals/habit-date.ts';
import { useUserTimeZone } from '../goals/habit-time-zone.ts';
import { NotesPageView } from '../notes/index.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { DayPanel } from './day-panel.tsx';
import { JournalDayControls } from './journal-day-controls.tsx';
import { longDay } from './journal-date.ts';

export function JournalDayPage() {
  const t = useT();
  const { day = '' } = useParams<{ day: string }>();
  const timeZone = useUserTimeZone();
  const today = todayInZone(timeZone);
  const valid = isDayKey(day);
  const future = valid && day > today;
  const open = useOpenJournalDay();
  const openDay = open.mutate;
  const [insertRequest, setInsertRequest] = useState<NoteEditorInsertRequest | undefined>();

  useEffect(() => {
    if (!valid || future) return;
    openDay(day);
  }, [day, future, openDay, valid]);

  useDocumentTitle(
    valid ? t('journal.day.title', { date: longDay(day, timeZone) }) : t('journal.title'),
  );

  if (!valid) {
    return (
      <Card padding="lg" className="grid justify-items-start gap-3">
        <h1 className="font-display text-2xl text-ink">{t('journal.invalidTitle')}</h1>
        <p className="text-base text-ink-2">{t('journal.invalidDescription')}</p>
        <Button asChild variant="secondary">
          <Link to="/diario">{t('journal.back')}</Link>
        </Button>
      </Card>
    );
  }

  if (future) {
    return (
      <Card padding="lg" className="grid justify-items-start gap-3">
        <h1 className="font-display text-2xl text-ink">{t('journal.futureTitle')}</h1>
        <p className="text-base text-ink-2">{t('journal.futureDescription')}</p>
        <Button asChild variant="secondary">
          <Link to="/diario">{t('journal.back')}</Link>
        </Button>
      </Card>
    );
  }

  const title = t('journal.day.title', { date: longDay(day, timeZone) });

  return (
    <div data-area="notes" className="grid min-w-0 gap-5">
      <nav aria-label={t('journal.title')} className="text-sm text-ink-3">
        <Link to="/diario" className="rounded-sm underline-offset-4 hover:underline">
          {t('journal.title')}
        </Link>
        <span aria-hidden="true"> / </span>
        <span aria-current="page" className="text-ink-2">
          {longDay(day, timeZone)}
        </span>
      </nav>

      {open.isError ? (
        <LoadError
          title={t('journal.openErrorTitle')}
          error={open.error}
          onRetry={() => {
            openDay(day);
          }}
        />
      ) : open.data === undefined || open.data.day !== day ? (
        <LoadingRows label={t('journal.loading')} rows={5} />
      ) : (
        <div className="grid min-w-0 gap-6 lg:grid-cols-[minmax(0,1fr)_330px]">
          <div className="grid min-w-0 gap-4">
            <JournalDayControls day={day} title={title} />
            <NotesPageView pageId={open.data.pageId} embedded insertRequest={insertRequest} />
          </div>
          <DayPanel
            day={day}
            onInsert={(blocks) => {
              setInsertRequest((current) => ({ id: (current?.id ?? 0) + 1, blocks }));
            }}
          />
        </div>
      )}
    </div>
  );
}
