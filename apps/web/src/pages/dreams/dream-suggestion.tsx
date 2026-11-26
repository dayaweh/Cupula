import type { Dream } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, useToast } from '@cupula/ui';
import { Sparkles } from 'lucide-react';
import { useState } from 'react';
import { useDismissDreamSuggestion } from '../../api/dream-hooks.ts';
import { useErrorToast } from '../../api/feedback.ts';
import { RealizeDreamDialog } from './realize-dialog.tsx';

export interface DreamSuggestionProps {
  readonly dream: Dream;
}

export function DreamSuggestion({ dream }: DreamSuggestionProps) {
  const t = useT();
  const dismiss = useDismissDreamSuggestion();
  const notifyError = useErrorToast();
  const { toast } = useToast();
  const [realizeOpen, setRealizeOpen] = useState(false);
  const suggestion = dream.realizedSuggestion;
  if (suggestion === null) return null;
  const link = dream.progress.find(
    (item) => item.targetType === suggestion.targetType && item.targetId === suggestion.targetId,
  );

  return (
    <>
      <div
        role="region"
        aria-label={t('dreams.detail.suggestionRegion')}
        className="flex flex-wrap items-center gap-2 rounded-md border border-area-soft bg-area-soft/60 p-2"
      >
        <Sparkles aria-hidden="true" className="size-4 shrink-0 text-area-deep" />
        <p className="min-w-0 flex-1 text-sm text-ink">
          {t('dreams.detail.suggestion', { title: suggestion.title })}
        </p>
        <Button
          size="sm"
          onClick={() => {
            setRealizeOpen(true);
          }}
        >
          {t('dreams.detail.suggestionAccept')}
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={link === undefined}
          onClick={() => {
            if (link === undefined) return;
            dismiss.mutate(
              { id: dream.id, linkId: link.linkId },
              {
                onSuccess: () => {
                  toast({ tone: 'neutral', title: t('dreams.detail.suggestionDismissed') });
                },
                onError: (error) => {
                  notifyError(error, t('dreams.detail.suggestionDismissFailed'));
                },
              },
            );
          }}
        >
          {t('dreams.detail.suggestionDismiss')}
        </Button>
      </div>
      {realizeOpen ? (
        <RealizeDreamDialog
          open
          dream={dream}
          onOpenChange={(open) => {
            if (!open) setRealizeOpen(false);
          }}
        />
      ) : null}
    </>
  );
}
