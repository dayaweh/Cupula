import type { CupolaSummary, CupolaRole } from '@cupula/contracts';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Badge,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  EmptyState,
  Field,
  Input,
  useToast,
} from '@cupula/ui';
import { Plus, Users } from 'lucide-react';
import { useState } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCupolaMembers,
  useCupolas,
  useCreateCupola,
  useDeleteCupola,
  useRenameCupola,
} from '../../api/cupolas-hooks.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ProjectsChrome } from './page-chrome.tsx';

/**
 * Cúpulas (contrato da fase 6, seções 2.1 e 7.8).
 *
 * Lista com papel, nº de membros e de projetos. Qualquer pessoa cria uma cúpula; renomear e
 * apagar são do dono, a pessoal não se apaga e uma cúpula com projeto vivo é recusada pelo
 * servidor, com o aviso dentro do diálogo. Os membros aparecem em leitura: o compartilhamento
 * real não existe nesta fase.
 */

const ROLE_LABEL_KEY = {
  owner: 'projetos.cupolas.role.owner',
  editor: 'projetos.cupolas.role.editor',
  viewer: 'projetos.cupolas.role.viewer',
} as const satisfies Record<CupolaRole, MessageKey>;

function cupolaCounts(t: ReturnType<typeof useT>, cupola: CupolaSummary): string {
  return `${t('projetos.cupolas.countMembers', { count: cupola.memberCount })} · ${t(
    'projetos.cupolas.countProjects',
    { count: cupola.projectCount },
  )}`;
}

interface CupolaFormProps {
  readonly initialName?: string;
  readonly submitLabel: string;
  readonly pending: boolean;
  readonly onSubmit: (name: string) => void;
}

function CupolaForm({ initialName = '', submitLabel, pending, onSubmit }: CupolaFormProps) {
  const t = useT();
  const [name, setName] = useState(initialName);
  const [error, setError] = useState<string | null>(null);

  return (
    <form
      className="grid gap-4"
      onSubmit={(event) => {
        event.preventDefault();
        const trimmed = name.trim();
        if (trimmed.length === 0) {
          setError(t('projetos.cupolas.createNameRequired'));
          return;
        }
        setError(null);
        onSubmit(trimmed);
      }}
    >
      <Field label={t('projetos.cupolas.createName')} error={error ?? undefined}>
        <Input
          value={name}
          autoFocus
          maxLength={80}
          placeholder={t('projetos.cupolas.createNamePlaceholder')}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Field>
      <DialogFooter>
        <Button type="submit" loading={pending} className="max-sm:min-h-11">
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

function MembersDialog({
  cupola,
  onOpenChange,
}: {
  readonly cupola: CupolaSummary | null;
  readonly onOpenChange: (open: boolean) => void;
}) {
  const t = useT();
  const members = useCupolaMembers(cupola?.id ?? '', cupola !== null);

  return (
    <Dialog
      open={cupola !== null}
      onOpenChange={(open) => {
        if (!open) onOpenChange(false);
      }}
    >
      <DialogContent closeLabel={t('projetos.statuses.cancel')}>
        <DialogHeader>
          <DialogTitle>
            {t('projetos.cupolas.membersTitle', { name: cupola?.name ?? '' })}
          </DialogTitle>
        </DialogHeader>
        {members.isPending ? (
          <LoadingRows label={t('projetos.cupolas.loading')} rows={2} />
        ) : members.isError ? (
          <LoadError
            title={t('projetos.cupolas.loadMembersFailed')}
            error={members.error}
            onRetry={() => {
              void members.refetch();
            }}
            size="sm"
          />
        ) : members.data.items.length === 0 ? (
          <p className="text-sm text-ink-2">{t('projetos.cupolas.membersEmpty')}</p>
        ) : (
          <ul className="grid gap-2">
            {members.data.items.map((member) => (
              <li
                key={member.userId}
                className="flex items-center justify-between gap-3 rounded-md border border-line bg-surface-2 px-3 py-2"
              >
                <bdi className="min-w-0 truncate text-md text-ink">{member.displayName}</bdi>
                <Badge tone="outline" size="sm">
                  {t(ROLE_LABEL_KEY[member.role])}
                </Badge>
              </li>
            ))}
          </ul>
        )}
        <p className="rounded-md border border-line bg-surface-2 p-3 text-sm text-ink-2">
          {t('projetos.cupolas.sharingNotice')}
        </p>
      </DialogContent>
    </Dialog>
  );
}

export function CupolasPage() {
  const t = useT();
  useDocumentTitle(t('projetos.cupolas.title'));
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const cupolas = useCupolas();
  const create = useCreateCupola();
  const rename = useRenameCupola();
  const remove = useDeleteCupola();

  const [creating, setCreating] = useState(false);
  const [renaming, setRenaming] = useState<CupolaSummary | null>(null);
  const [removing, setRemoving] = useState<CupolaSummary | null>(null);
  const [removeError, setRemoveError] = useState<string | null>(null);
  const [viewingMembers, setViewingMembers] = useState<CupolaSummary | null>(null);

  const items = cupolas.data?.items ?? [];

  const openRemove = (cupola: CupolaSummary) => {
    setRemoveError(null);
    setRemoving(cupola);
  };

  const confirmRemove = () => {
    if (removing === null) return;
    const target = removing;
    remove.mutate(target.id, {
      onSuccess: () => {
        setRemoving(null);
        toast({ tone: 'success', title: t('projetos.cupolas.removed') });
      },
      onError: (error) => {
        setRemoveError(
          error instanceof Error && error.message.length > 0
            ? error.message
            : t('projetos.cupolas.removeFailed'),
        );
      },
    });
  };

  return (
    <div data-area="projects" className="grid gap-6">
      <ProjectsChrome
        active="cupolas"
        actions={
          <Button
            className="max-sm:min-h-11"
            iconStart={<Plus aria-hidden="true" />}
            onClick={() => {
              setCreating(true);
            }}
          >
            {t('projetos.cupolas.newCupola')}
          </Button>
        }
      />

      {cupolas.isPending ? (
        <LoadingRows label={t('projetos.cupolas.loading')} rows={3} />
      ) : cupolas.isError ? (
        <LoadError
          title={t('projetos.cupolas.errorTitle')}
          error={cupolas.error}
          onRetry={() => {
            void cupolas.refetch();
          }}
        />
      ) : items.length === 0 ? (
        <EmptyState
          title={t('projetos.cupolas.emptyTitle')}
          description={t('projetos.cupolas.emptyDescription')}
        />
      ) : (
        <div role="region" aria-label={t('projetos.cupolas.listLabel')}>
          <ul className="grid gap-3 sm:grid-cols-2">
            {items.map((cupola) => (
              <li key={cupola.id} className="min-w-0">
                <article aria-label={cupola.name} className="min-w-0">
                  <Card padding="md" className="grid gap-3">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <h2 className="min-w-0 flex-1 font-display text-xl leading-snug font-medium text-ink">
                        <bdi>{cupola.name}</bdi>
                      </h2>
                      {cupola.isPersonal ? (
                        <Badge tone="area" size="sm" shape="pill">
                          {t('projetos.cupolas.personal')}
                        </Badge>
                      ) : null}
                      <Badge tone="outline" size="sm">
                        {t(ROLE_LABEL_KEY[cupola.role])}
                      </Badge>
                    </div>
                    <p className="text-sm text-ink-3">{cupolaCounts(t, cupola)}</p>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        className="max-sm:min-h-11"
                        iconStart={<Users aria-hidden="true" />}
                        onClick={() => {
                          setViewingMembers(cupola);
                        }}
                      >
                        {t('projetos.cupolas.members', { name: cupola.name })}
                      </Button>
                      {cupola.role === 'owner' ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="max-sm:min-h-11"
                          onClick={() => {
                            setRenaming(cupola);
                          }}
                        >
                          {t('projetos.cupolas.rename', { name: cupola.name })}
                        </Button>
                      ) : null}
                      {cupola.role === 'owner' && !cupola.isPersonal ? (
                        <Button
                          variant="secondary"
                          size="sm"
                          className="max-sm:min-h-11"
                          onClick={() => {
                            openRemove(cupola);
                          }}
                        >
                          {t('projetos.cupolas.remove', { name: cupola.name })}
                        </Button>
                      ) : null}
                    </div>
                  </Card>
                </article>
              </li>
            ))}
          </ul>
        </div>
      )}

      <Dialog open={creating} onOpenChange={setCreating}>
        <DialogContent closeLabel={t('projetos.statuses.cancel')}>
          <DialogHeader>
            <DialogTitle>{t('projetos.cupolas.createTitle')}</DialogTitle>
          </DialogHeader>
          {creating ? (
            <CupolaForm
              submitLabel={t('projetos.cupolas.createSave')}
              pending={create.isPending}
              onSubmit={(name) => {
                create.mutate(
                  { name },
                  {
                    onSuccess: () => {
                      setCreating(false);
                      toast({ tone: 'success', title: t('projetos.cupolas.created') });
                    },
                    onError: (error) => {
                      notifyError(error, t('projetos.cupolas.createFailed'));
                    },
                  },
                );
              }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={renaming !== null}
        onOpenChange={(open) => {
          if (!open) setRenaming(null);
        }}
      >
        <DialogContent closeLabel={t('projetos.statuses.cancel')}>
          <DialogHeader>
            <DialogTitle>{t('projetos.cupolas.renameTitle')}</DialogTitle>
          </DialogHeader>
          {renaming === null ? null : (
            <CupolaForm
              key={renaming.id}
              initialName={renaming.name}
              submitLabel={t('projetos.cupolas.renameSave')}
              pending={rename.isPending}
              onSubmit={(name) => {
                rename.mutate(
                  { id: renaming.id, input: { baseRevision: renaming.revision, name } },
                  {
                    onSuccess: () => {
                      setRenaming(null);
                      toast({ tone: 'success', title: t('projetos.cupolas.renamed') });
                    },
                    onError: (error) => {
                      notifyError(error, t('projetos.cupolas.renameFailed'));
                    },
                  },
                );
              }}
            />
          )}
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={removing !== null}
        onOpenChange={(open) => {
          if (!open) {
            setRemoving(null);
            setRemoveError(null);
          }
        }}
      >
        <AlertDialogContent className="max-lg:[&_button]:min-h-12">
          <AlertDialogTitle>{t('projetos.cupolas.removeTitle')}</AlertDialogTitle>
          <AlertDialogDescription>
            {t('projetos.cupolas.removeDescription', { name: removing?.name ?? '' })}
          </AlertDialogDescription>
          {removeError === null ? null : (
            <p
              role="alert"
              className="rounded-md border border-danger-mid bg-danger-soft p-2.5 text-sm text-danger-ink"
            >
              {removeError}
            </p>
          )}
          <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <AlertDialogCancel asChild>
              <Button variant="secondary">{t('projetos.statuses.cancel')}</Button>
            </AlertDialogCancel>
            <Button variant="danger" loading={remove.isPending} onClick={confirmRemove}>
              {t('projetos.cupolas.removeConfirm')}
            </Button>
          </div>
        </AlertDialogContent>
      </AlertDialog>

      <MembersDialog
        cupola={viewingMembers}
        onOpenChange={(open) => {
          if (!open) setViewingMembers(null);
        }}
      />
    </div>
  );
}
