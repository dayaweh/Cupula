import type { PersonDetail } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useDeletePerson, usePersonImpact } from '../../api/people-hooks.ts';
import { undoPersonActivity } from './person-undo.ts';

export interface PersonDeleteDialogProps {
  readonly open: boolean;
  readonly person: PersonDetail;
  readonly onOpenChange: (open: boolean) => void;
}

export function PersonDeleteDialog({ open, person, onOpenChange }: PersonDeleteDialogProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const remove = useDeletePerson();
  const impact = usePersonImpact(person.id, open);
  const client = useQueryClient();
  const navigate = useNavigate();

  const confirm = () => {
    remove.mutate(person.id, {
      onSuccess: () => {
        onOpenChange(false);
        void navigate('/pessoas');
        toast({
          tone: 'neutral',
          title: t('people.person.deleted'),
          description: person.name,
          action: {
            label: t('people.person.undo'),
            altText: t('people.person.undoAlt', { name: person.name }),
            onClick: () => {
              void (async () => {
                try {
                  const restored = await undoPersonActivity(['person_delete'], person.id);
                  if (!restored) {
                    toast({ tone: 'danger', title: t('people.person.undoFailed') });
                    return;
                  }
                  await client.invalidateQueries();
                  toast({ tone: 'success', title: t('people.person.undone') });
                } catch (error) {
                  notifyError(error, t('people.person.undoFailed'));
                }
              })();
            },
          },
        });
      },
      onError: (error) => {
        notifyError(error, t('people.person.deleteFailed'));
      },
    });
  };

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="max-lg:[&_button]:min-h-12">
        <AlertDialogTitle>{t('people.person.deleteTitle', { name: person.name })}</AlertDialogTitle>
        <AlertDialogDescription>{t('people.person.deleteIntro')}</AlertDialogDescription>
        {impact.isPending ? (
          <p role="status" className="text-sm text-ink-3">
            {t('people.person.loadingImpact')}
          </p>
        ) : impact.isError ? (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {t('people.person.impactFailed')}
          </p>
        ) : (
          <ul className="grid gap-1.5 text-sm text-ink-2">
            <li>
              {t('people.person.deleteMentions', {
                count: impact.data.mentions,
                notes: impact.data.notes,
              })}
            </li>
            <li>{t('people.person.deleteEvents', { count: impact.data.events })}</li>
            <li>{t('people.person.deleteTasks', { count: impact.data.tasks })}</li>
            <li>{t('people.person.deleteInteractions', { count: impact.data.interactions })}</li>
            <li>{t('people.person.deleteNote')}</li>
          </ul>
        )}
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </AlertDialogCancel>
          <Button
            variant="danger"
            loading={remove.isPending}
            disabled={impact.isPending}
            onClick={confirm}
          >
            {t('people.person.deleteConfirm')}
          </Button>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}
