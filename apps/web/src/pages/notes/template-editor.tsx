import type { EditorDoc, NoteTemplateSummary } from '@cupula/contracts';
import { createEmptyNoteDoc, NoteEditor } from '@cupula/editor';
import { useT } from '@cupula/i18n/react';
import {
  Button,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  Textarea,
  useToast,
} from '@cupula/ui';
import { useCallback, useId, useMemo, useState, type SyntheticEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import {
  useCreateNoteTemplate,
  useNoteTemplate,
  useUpdateNoteTemplate,
} from '../../api/notes-hooks.ts';
import { listLinkTargets } from '../../api/notes.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';

/**
 * Editor de modelo (contrato da fase 1, seções 2.12, 5.4, 7.1 e 9.5/E4).
 *
 * O modelo próprio é um documento de verdade: o `NoteEditor` abre o JSON do modelo e o
 * formulário envia nome, descrição, ícone e `doc` no `PATCH /templates/:ref`. Criar um modelo
 * abre o mesmo editor com documento vazio. Embutido nunca chega aqui: a galeria só oferece
 * "Duplicar" para ele.
 */

const NOOP_UPLOAD = () => undefined;

export interface TemplateEditorDialogProps {
  readonly open: boolean;
  /** `null` cria um modelo novo; um resumo abre o modelo próprio para editar. */
  readonly template: NoteTemplateSummary | null;
  readonly onOpenChange: (open: boolean) => void;
}

export function TemplateEditorDialog({ open, template, onOpenChange }: TemplateEditorDialogProps) {
  const t = useT();
  const detail = useNoteTemplate(template?.ref ?? '');
  const emptyDoc = useMemo(() => createEmptyNoteDoc(), []);
  const initialDoc: EditorDoc | null = template === null ? emptyDoc : (detail.data?.doc ?? null);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        closeLabel={t('common.close')}
        size="lg"
        className="max-lg:[&_button[data-item]]:w-12 max-lg:[&_button]:min-h-12 max-lg:[&_button]:min-w-12! max-lg:[&_input]:h-12"
      >
        <DialogHeader>
          <DialogTitle>
            {template === null
              ? t('notes.templates.formCreateTitle')
              : t('notes.templates.formEditTitle')}
          </DialogTitle>
        </DialogHeader>

        {template !== null && detail.isPending ? (
          <LoadingRows label={t('notes.templates.loading')} rows={3} />
        ) : template !== null && detail.isError ? (
          <LoadError
            size="sm"
            title={t('notes.templates.errorTitle')}
            error={detail.error}
            onRetry={() => {
              void detail.refetch();
            }}
          />
        ) : initialDoc !== null ? (
          <TemplateEditorForm
            key={template?.ref ?? 'new'}
            template={template}
            initialDoc={initialDoc}
            onDone={() => {
              onOpenChange(false);
            }}
          />
        ) : null}
      </DialogContent>
    </Dialog>
  );
}

interface TemplateEditorFormProps {
  readonly template: NoteTemplateSummary | null;
  readonly initialDoc: EditorDoc;
  readonly onDone: () => void;
}

function TemplateEditorForm({ template, initialDoc, onDone }: TemplateEditorFormProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const create = useCreateNoteTemplate();
  const update = useUpdateNoteTemplate();
  const [name, setName] = useState(template?.name ?? '');
  const [description, setDescription] = useState(template?.description ?? '');
  const [icon, setIcon] = useState(template?.icon ?? '');
  const [doc, setDoc] = useState<EditorDoc>(initialDoc);
  const [nameError, setNameError] = useState<string | undefined>(undefined);
  const contentId = useId();
  const searchLinkTargets = useCallback(async (term: string, signal?: AbortSignal) => {
    const result = await listLinkTargets(term, signal);
    return result.items;
  }, []);

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length === 0) {
      setNameError(t('notes.templates.nameRequired'));
      return;
    }
    setNameError(undefined);
    const iconValue = icon.trim();

    if (template === null) {
      create.mutate(
        {
          name: clean,
          description: description.trim(),
          ...(iconValue.length > 0 ? { icon: iconValue } : {}),
          doc,
        },
        {
          onSuccess: () => {
            toast({ tone: 'success', title: t('notes.templates.created') });
            onDone();
          },
          onError: (error) => {
            notifyError(error, t('notes.templates.saveFailed'));
          },
        },
      );
      return;
    }

    update.mutate(
      {
        ref: template.ref,
        input: {
          name: clean,
          description: description.trim(),
          icon: iconValue.length > 0 ? iconValue : null,
          doc,
        },
      },
      {
        onSuccess: () => {
          toast({ tone: 'success', title: t('notes.templates.updated') });
          onDone();
        },
        onError: (error) => {
          notifyError(error, t('notes.templates.saveFailed'));
        },
      },
    );
  };

  return (
    <form noValidate onSubmit={submit} className="grid gap-4">
      <Field label={t('notes.templates.name')} error={nameError}>
        <Input
          autoFocus
          value={name}
          maxLength={120}
          dir="auto"
          placeholder={t('notes.templates.namePlaceholder')}
          onChange={(event) => {
            setName(event.target.value);
          }}
        />
      </Field>
      <Field label={t('notes.templates.descriptionField')}>
        <Textarea
          rows={2}
          value={description}
          maxLength={300}
          dir="auto"
          placeholder={t('notes.templates.descriptionPlaceholder')}
          onChange={(event) => {
            setDescription(event.target.value);
          }}
        />
      </Field>
      <Field label={t('notes.templates.icon')} hint={t('common.optional')}>
        <Input
          value={icon}
          maxLength={64}
          dir="auto"
          placeholder={t('notes.templates.iconPlaceholder')}
          onChange={(event) => {
            setIcon(event.target.value);
          }}
        />
      </Field>

      <div className="grid gap-1.5">
        <h3 id={contentId} className="text-md font-medium text-ink">
          {t('notes.templates.contentLabel')}
        </h3>
        <p className="text-sm text-ink-3">{t('notes.templates.contentHint')}</p>
        <div className="max-h-80 overflow-x-auto overflow-y-auto rounded-md border border-line bg-surface-2 p-3">
          <NoteEditor
            doc={doc}
            revision={1}
            labelledBy={contentId}
            onSave={setDoc}
            onUpload={NOOP_UPLOAD}
            searchLinkTargets={searchLinkTargets}
          />
        </div>
      </div>

      <DialogFooter>
        <Button
          variant="secondary"
          onClick={() => {
            onDone();
          }}
        >
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={create.isPending || update.isPending}>
          {t('notes.templates.save')}
        </Button>
      </DialogFooter>
    </form>
  );
}
