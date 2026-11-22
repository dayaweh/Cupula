import { useT } from '@cupula/i18n/react';
import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  useToast,
} from '@cupula/ui';
import { ArrowDownUp } from 'lucide-react';
import { useState } from 'react';
import { useSearchParams } from 'react-router';
import { useErrorToast } from '../../api/feedback.ts';
import { useExportPeopleVCard } from '../../api/people-hooks.ts';
import type { PeopleExportRequest } from '../../api/people.ts';
import { PeopleImportDialog } from './people-import-dialog.tsx';

function downloadVCard(fileName: string, text: string): void {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/vcard;charset=utf-8' }));
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  anchor.rel = 'noopener';
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => {
    URL.revokeObjectURL(url);
  }, 1_000);
}

export function PeopleTransferMenu() {
  const t = useT();
  const { toast } = useToast();
  const notifyError = useErrorToast();
  const [params] = useSearchParams();
  const exportVCard = useExportPeopleVCard();
  const [importOpen, setImportOpen] = useState(false);

  const circleId = params.get('circulo') ?? '';
  const tagId = params.get('tag') ?? '';
  const areaId = params.get('area') ?? '';
  const filtered = circleId !== '' || tagId !== '' || areaId !== '';

  const runExport = (photos: boolean) => {
    const query: PeopleExportRequest = {
      photos,
      ...(circleId === '' ? {} : { circleId }),
      ...(tagId === '' ? {} : { tagId }),
      ...(areaId === '' ? {} : { areaId }),
    };
    void exportVCard
      .mutateAsync(query)
      .then((file) => {
        downloadVCard(file.fileName, file.text);
        toast({
          tone: 'success',
          title: t('people.transfer.exportDone'),
          description: file.fileName,
        });
      })
      .catch((error: unknown) => {
        notifyError(error, t('people.transfer.exportFailed'));
      });
  };

  return (
    <>
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="secondary"
            className="max-sm:min-h-11"
            aria-label={t('people.transfer.label')}
            iconStart={<ArrowDownUp aria-hidden="true" />}
            loading={exportVCard.isPending}
          >
            {t('people.transfer.trigger')}
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuItem
            onSelect={() => {
              setImportOpen(true);
            }}
          >
            {t('people.transfer.import')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              runExport(true);
            }}
          >
            {filtered ? t('people.transfer.exportFiltered') : t('people.transfer.exportAll')}
          </DropdownMenuItem>
          <DropdownMenuItem
            onSelect={() => {
              runExport(false);
            }}
          >
            {t('people.transfer.exportNoPhotos')}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>

      <PeopleImportDialog open={importOpen} onOpenChange={setImportOpen} />
    </>
  );
}
