import type { CupolaRole, ProjectDetail, ProjectNote } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  Field,
  Select,
  useToast,
} from '@cupula/ui';
import { useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, FileText, Link2, Trash2, Unlink } from 'lucide-react';
import { useState, type SyntheticEvent } from 'react';
import { Link } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { usePageChildren, useRestorePage, useTrashPage } from '../../api/notes-hooks.ts';
import { projectsKeys, useUpdateProject } from '../../api/projects-hooks.ts';

/**
 * Nota compartilhada no detalhe do projeto (contrato da fase 6, seções 2.2, 4.5 e 7.4).
 *
 * O bloco mostra a prévia e o link da nota; o editor da nota em si é da pista D7. Vincular e
 * desvincular é ato de `editor`/`owner` e passa por `PATCH /projects/:id { pageId }`; o
 * `owner` também move a nota para a lixeira e restaura. O `viewer` só lê.
 *
 * A nota na lixeira continua aparecendo no projeto como aviso, sem sumir da tela.
 */

export interface DetailNoteProps {
  readonly project: Pick<ProjectDetail, 'id' | 'name' | 'revision' | 'note' | 'pageId'>;
  readonly role: CupolaRole;
}

const ROLE_KEY = {
  owner: 'projetos.detail.role.owner',
  editor: 'projetos.detail.role.editor',
  viewer: 'projetos.detail.role.viewer',
} as const;

export function DetailNote({ project, role }: DetailNoteProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const client = useQueryClient();
  const update = useUpdateProject();
  const trash = useTrashPage();
  const restore = useRestorePage();
  const [unlinking, setUnlinking] = useState(false);
  const [trashing, setTrashing] = useState(false);

  const canWrite = role !== 'viewer';
  const isOwner = role === 'owner';
  const note = project.note;

  const refreshProject = async () => {
    await client.invalidateQueries({ queryKey: projectsKeys.detail(project.id) });
  };

  const unlink = () => {
    update.mutate(
      { id: project.id, input: { baseRevision: project.revision, pageId: null } },
      {
        onSuccess: () => {
          setUnlinking(false);
          toast({ tone: 'success', title: t('projetos.detail.noteUnlinked') });
        },
        onError: (error) => {
          notifyError(error, t('projetos.detail.noteUnlinkFailed'));
        },
      },
    );
  };

  const moveToTrash = (page: ProjectNote) => {
    trash.mutate(page.pageId, {
      onSuccess: () => {
        setTrashing(false);
        void refreshProject();
        toast({ tone: 'neutral', title: t('projetos.detail.noteTrashedToast') });
      },
      onError: (error) => {
        notifyError(error, t('projetos.detail.noteTrashFailed'));
      },
    });
  };

  const restoreNote = (page: ProjectNote) => {
    restore.mutate(page.pageId, {
      onSuccess: () => {
        void refreshProject();
        toast({ tone: 'success', title: t('projetos.detail.noteRestored') });
      },
      onError: (error) => {
        notifyError(error, t('projetos.detail.noteRestoreFailed'));
      },
    });
  };

  return (
    <Card
      padding="md"
      role="region"
      aria-label={t('projetos.detail.noteLabel')}
      className="grid gap-4"
    >
      <div className="flex items-start gap-2.5">
        <span className="grid size-9 shrink-0 place-items-center rounded-md bg-area-soft text-area-deep">
          <FileText aria-hidden="true" className="size-5" />
        </span>
        <div className="grid min-w-0 flex-1 gap-0.5">
          <h2 className="font-display text-xl leading-snug font-medium text-ink">
            {t('projetos.detail.noteLabel')}
          </h2>
          {note === null ? (
            <p className="text-sm text-ink-3">{t('projetos.detail.noteNoneDescription')}</p>
          ) : (
            <p className="text-sm text-ink-3">
              {t('projetos.detail.noteRole', { role: t(ROLE_KEY[role]) })}
            </p>
          )}
        </div>
      </div>

      {note === null ? (
        <div className="grid gap-3">
          <p className="text-md text-ink-2">{t('projetos.detail.noteNone')}</p>
          {canWrite ? (
            <NoteLinkForm
              linking={update.isPending}
              onLink={(pageId) => {
                update.mutate(
                  { id: project.id, input: { baseRevision: project.revision, pageId } },
                  {
                    onSuccess: () => {
                      toast({ tone: 'success', title: t('projetos.detail.noteLinked') });
                    },
                    onError: (error) => {
                      notifyError(error, t('projetos.detail.noteLinkFailed'));
                    },
                  },
                );
              }}
            />
          ) : (
            <p className="text-sm text-ink-3">{t('projetos.detail.noteViewerHint')}</p>
          )}
        </div>
      ) : note.deletedAt === null ? (
        <div className="grid gap-3">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
            <Link
              to={`/anotacoes/${encodeURIComponent(note.pageId)}`}
              className="inline-flex min-h-11 items-center gap-1.5 text-md font-medium text-ink underline-offset-4 hover:underline"
            >
              <FileText aria-hidden="true" className="size-4" />
              <bdi>{note.title}</bdi>
            </Link>
            <Badge tone="outline">{t(ROLE_KEY[role])}</Badge>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="secondary" size="sm" className="max-sm:min-h-11">
              <Link to={`/anotacoes/${encodeURIComponent(note.pageId)}`}>
                <Link2 aria-hidden="true" />
                {t('projetos.detail.noteOpen')}
              </Link>
            </Button>
            {canWrite ? (
              <Button
                variant="secondary"
                size="sm"
                className="max-sm:min-h-11"
                iconStart={<Unlink aria-hidden="true" />}
                onClick={() => {
                  setUnlinking(true);
                }}
              >
                {t('projetos.detail.noteUnlink')}
              </Button>
            ) : (
              <span className="text-sm text-ink-3">{t('projetos.detail.noteViewerHint')}</span>
            )}
            {isOwner ? (
              <Button
                variant="ghost"
                size="sm"
                className="text-danger-ink max-sm:min-h-11"
                iconStart={<Trash2 aria-hidden="true" />}
                onClick={() => {
                  setTrashing(true);
                }}
              >
                {t('projetos.detail.noteTrash')}
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <div
          role="alert"
          className="grid gap-2 rounded-lg border border-warning-mid bg-warning-soft p-3 text-warning-ink"
        >
          <p className="text-md font-semibold">{t('projetos.detail.noteTrashed')}</p>
          <p className="text-sm text-ink-2">{t('projetos.detail.noteTrashedDescription')}</p>
          {isOwner ? (
            <div>
              <Button
                variant="secondary"
                size="sm"
                className="max-sm:min-h-11"
                iconStart={<ArchiveRestore aria-hidden="true" />}
                loading={restore.isPending}
                onClick={() => {
                  restoreNote(note);
                }}
              >
                {t('projetos.detail.noteRestore')}
              </Button>
            </div>
          ) : null}
        </div>
      )}

      <AlertDialog open={unlinking} onOpenChange={setUnlinking}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.detail.noteUnlinkTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {note === null ? null : (
              <bdi>{t('projetos.detail.noteUnlinkDescription', { title: note.title })}</bdi>
            )}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button variant="danger" loading={update.isPending} onClick={unlink}>
                {t('projetos.detail.noteUnlinkConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <AlertDialog open={trashing} onOpenChange={setTrashing}>
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.detail.noteTrashTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {note === null ? null : (
              <bdi>{t('projetos.detail.noteTrashDescription', { title: note.title })}</bdi>
            )}
          </AlertDialogDescription>
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('common.cancel')}</Button>
            </AlertDialogCancel>
            <AlertDialogAction asChild>
              <Button
                variant="danger"
                loading={trash.isPending}
                onClick={() => {
                  if (note !== null) moveToTrash(note);
                }}
              >
                {t('projetos.detail.noteTrashConfirm')}
              </Button>
            </AlertDialogAction>
          </div>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  );
}

interface NoteLinkFormProps {
  readonly linking: boolean;
  readonly onLink: (pageId: string) => void;
}

/** Escolhe uma nota pessoal sem subpáginas (2.2); só monta quando o papel pode escrever. */
function NoteLinkForm({ linking, onLink }: NoteLinkFormProps) {
  const t = useT();
  const pages = usePageChildren(null);
  const [pageId, setPageId] = useState('');

  const options = (pages.data?.pages ?? [])
    .flatMap((page) => page.items)
    .filter((page) => page.childCount === 0)
    .sort((left, right) => left.title.localeCompare(right.title, 'pt-BR'));

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (pageId.length === 0) return;
    onLink(pageId);
  };

  return (
    <form noValidate onSubmit={submit} className="flex flex-wrap items-end gap-2">
      <Field label={t('projetos.detail.noteChoose')} className="min-w-56 flex-1">
        <Select
          value={pageId}
          disabled={pages.isPending || linking}
          onChange={(event) => {
            setPageId(event.target.value);
          }}
        >
          <option value="">{t('projetos.detail.noteChoose')}</option>
          {options.map((page) => (
            <option key={page.id} value={page.id}>
              {page.title}
            </option>
          ))}
        </Select>
      </Field>
      <Button
        type="submit"
        variant="secondary"
        iconStart={<Link2 aria-hidden="true" />}
        loading={linking}
        disabled={pageId.length === 0 || linking}
      >
        {t('projetos.detail.noteLinkAction')}
      </Button>
      {pages.isSuccess && options.length === 0 ? (
        <p className="w-full text-sm text-ink-3">{t('projetos.detail.noteNoPages')}</p>
      ) : null}
    </form>
  );
}
