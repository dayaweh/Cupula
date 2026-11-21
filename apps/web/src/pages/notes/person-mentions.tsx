import type { PersonMentionResolved, PersonMentionTarget } from '@cupula/contracts';
import type { NoteMentionTargetSearch } from '@cupula/editor';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
} from '@cupula/ui';
import { useQuery } from '@tanstack/react-query';
import { useCallback, useMemo, useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { notesKeys } from '../../api/notes-hooks.ts';
import { getPageMentions } from '../../api/notes.ts';
import { useCreatePerson } from '../../api/people-hooks.ts';
import { listMentionTargets } from '../../api/people.ts';

export interface PersonMentionCreateRequest {
  readonly name: string;
  readonly onCreated: (person: PersonMentionTarget) => void;
}

export function usePersonMentionSearch(): NoteMentionTargetSearch {
  return useCallback(async (term: string, signal?: AbortSignal) => {
    const result = await listMentionTargets(term, undefined, signal);
    return result.items;
  }, []);
}

export function usePersonMentionResolver(
  pageId: string,
  enabled = true,
): (personId: string) => PersonMentionResolved | null {
  const mentions = useQuery({
    queryKey: notesKeys.pageMentions(pageId),
    queryFn: ({ signal }) => getPageMentions(pageId, signal),
    enabled: enabled && pageId.length > 0,
  });
  const byId = useMemo(() => {
    const map = new Map<string, PersonMentionResolved>();
    for (const item of mentions.data?.items ?? []) map.set(item.personId, item);
    return map;
  }, [mentions.data]);

  return useCallback((personId: string) => byId.get(personId) ?? null, [byId]);
}

export interface PersonMentionCreateDialogProps {
  readonly request: PersonMentionCreateRequest;
  readonly onClose: () => void;
}

export function PersonMentionCreateDialog({ request, onClose }: PersonMentionCreateDialogProps) {
  const t = useT();
  const notifyError = useErrorToast();
  const create = useCreatePerson();
  const [name, setName] = useState(request.name);
  const [nickname, setNickname] = useState('');
  const [nameError, setNameError] = useState<string | undefined>(undefined);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length === 0) {
      setNameError(t('editor.personMention.createNameRequired'));
      return;
    }
    setNameError(undefined);
    const cleanNickname = nickname.trim();

    create.mutate(
      { name: clean, ...(cleanNickname.length > 0 ? { nickname: cleanNickname } : {}) },
      {
        onSuccess: (person) => {
          request.onCreated({
            id: person.id,
            name: person.name,
            nickname: person.nickname,
            photoFileId: person.photoFileId,
          });
          onClose();
        },
        onError: (error) => {
          notifyError(error, t('editor.personMention.createFailed'));
        },
      },
    );
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        closeLabel={t('common.close')}
        size="sm"
        className="max-lg:[&_button]:min-h-12"
      >
        <DialogHeader>
          <DialogTitle>{t('editor.personMention.createTitle')}</DialogTitle>
          <DialogDescription>{t('editor.personMention.createDescription')}</DialogDescription>
        </DialogHeader>
        <form noValidate onSubmit={submit} className="mt-4 grid gap-4">
          <Field label={t('editor.personMention.createName')} error={nameError}>
            <Input
              autoFocus
              value={name}
              maxLength={120}
              dir="auto"
              onChange={(event) => {
                setName(event.target.value);
              }}
            />
          </Field>
          <Field label={t('editor.personMention.createNickname')} hint={t('common.optional')}>
            <Input
              value={nickname}
              maxLength={60}
              dir="auto"
              onChange={(event) => {
                setNickname(event.target.value);
              }}
            />
          </Field>
          <DialogFooter>
            <Button variant="secondary" onClick={onClose}>
              {t('common.cancel')}
            </Button>
            <Button type="submit" loading={create.isPending}>
              {t('editor.personMention.createSubmit')}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
