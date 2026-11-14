import type { PageSummary } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import { Button, Popover, PopoverContent, PopoverTrigger, useToast } from '@cupula/ui';
import { ImageUp, ImageOff } from 'lucide-react';
import { useRef, useState, type ChangeEvent } from 'react';
import { useErrorToast } from '../../api/feedback.ts';
import { useUploadPageAttachment, useUpdatePage } from '../../api/notes-hooks.ts';

/**
 * Seletor de capa (contrato da fase 1, seções 2.10, 7.2 e 9.5/E3).
 *
 * A capa é um anexo cifrado: o upload vai por `POST /files` com `pageId` no multipart
 * (`useUploadPageAttachment`), e o `fileId` devolvido vira `coverFileId` da página. A imagem
 * é servida pela rota de arquivos, na mesma origem; SVG não entra (o `accept` e o servidor
 * recusam o que não for raster).
 */

const COVER_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif';

export interface CoverPickerProps {
  readonly page: PageSummary;
}

export function CoverPicker({ page }: CoverPickerProps) {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const upload = useUploadPageAttachment(page.id);
  const update = useUpdatePage();
  const input = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);

  const changed = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;

    upload.mutate(file, {
      onSuccess: (meta) => {
        update.mutate(
          { id: page.id, input: { coverFileId: meta.id } },
          {
            onSuccess: () => {
              setOpen(false);
              toast({ tone: 'success', title: t('notes.cover.saved') });
            },
            onError: (error) => {
              notifyError(error, t('notes.cover.failed'));
            },
          },
        );
      },
      onError: (error) => {
        notifyError(error, t('notes.cover.failed'));
      },
    });
  };

  const remove = () => {
    update.mutate(
      { id: page.id, input: { coverFileId: null } },
      {
        onSuccess: () => {
          setOpen(false);
          toast({ title: t('notes.cover.removed') });
        },
        onError: (error) => {
          notifyError(error, t('notes.cover.removeFailed'));
        },
      },
    );
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button variant="secondary" size="sm" iconStart={<ImageUp aria-hidden="true" />}>
          {t('notes.cover.label')}
        </Button>
      </PopoverTrigger>
      <PopoverContent
        size="md"
        align="end"
        className="max-w-[calc(100vw-1.5rem)] max-lg:[&_button]:min-h-12"
      >
        <div className="grid gap-3">
          <p className="text-sm text-ink-3">{t('notes.cover.hint')}</p>
          <input
            ref={input}
            type="file"
            accept={COVER_ACCEPT}
            aria-label={t('notes.cover.choose')}
            className="sr-only"
            onChange={changed}
          />
          <Button
            size="sm"
            loading={upload.isPending || update.isPending}
            iconStart={<ImageUp aria-hidden="true" />}
            onClick={() => {
              input.current?.click();
            }}
          >
            {page.coverFileId ? t('notes.cover.change') : t('notes.cover.choose')}
          </Button>
          {page.coverFileId ? (
            <Button
              variant="ghost"
              size="sm"
              iconStart={<ImageOff aria-hidden="true" />}
              disabled={update.isPending}
              onClick={remove}
            >
              {t('notes.cover.remove')}
            </Button>
          ) : null}
          {upload.isPending ? (
            <p role="status" className="text-sm text-ink-3">
              {t('notes.cover.uploading')}
            </p>
          ) : null}
        </div>
      </PopoverContent>
    </Popover>
  );
}
