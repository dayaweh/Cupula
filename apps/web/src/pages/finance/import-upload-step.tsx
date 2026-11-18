import type { FinanceAccount, FinanceImportFormat } from '@cupula/contracts';
import { formatBytes } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Field, Select, cn } from '@cupula/ui';
import { FileUp, Upload } from 'lucide-react';
import {
  useRef,
  useState,
  type ChangeEvent,
  type DragEvent,
  type SyntheticEvent,
  type ReactNode,
} from 'react';
import { fileNameOf } from './import-model.tsx';

/**
 * Passo 1 — envio do extrato (contrato da fase 5, seções 2.9, 6.3 e 7.3).
 *
 * A conta é escolhida entre as não arquivadas; o formato sai da extensão do arquivo e pode ser
 * trocado à mão; o arquivo entra pelo seletor ou por arrastar-e-soltar. O teto de 5 MB é
 * conferido **aqui**, antes de qualquer envio, e a mensagem diz o tamanho que chegou. O
 * arquivo não é lido no navegador: quem lê é o servidor, na prévia multipart.
 */

export interface ImportUploadStepProps {
  accounts: readonly FinanceAccount[];
  accountId: string;
  onAccountChange: (id: string) => void;
  format: FinanceImportFormat;
  onFormatChange: (format: FinanceImportFormat) => void;
  detectedFormat: FinanceImportFormat | null;
  file: File | null;
  onFileChange: (file: File | null) => void;
  accountError: string | undefined;
  fileError: string | undefined;
  sending: boolean;
  alert: ReactNode;
  onSubmit: () => void;
}

export function ImportUploadStep({
  accounts,
  accountId,
  onAccountChange,
  format,
  onFormatChange,
  detectedFormat,
  file,
  onFileChange,
  accountError,
  fileError,
  sending,
  alert,
  onSubmit,
}: ImportUploadStepProps) {
  const t = useT();
  const input = useRef<HTMLInputElement>(null);
  const [dragging, setDragging] = useState(false);

  const pick = (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0];
    event.target.value = '';
    if (chosen) onFileChange(chosen);
  };

  const drop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragging(false);
    const dropped = event.dataTransfer.files.item(0);
    if (dropped) onFileChange(dropped);
  };

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    onSubmit();
  };

  return (
    <section aria-labelledby="import-upload-title" className="grid min-w-0 gap-4">
      <div className="grid gap-1">
        <h2
          id="import-upload-title"
          tabIndex={-1}
          className="font-display text-xl font-medium text-ink"
        >
          {t('finance.import.upload.title')}
        </h2>
        <p className="text-md text-pretty text-ink-2">{t('finance.import.upload.description')}</p>
      </div>

      {alert}

      <Card>
        <form noValidate className="grid gap-5" onSubmit={submit}>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field
              label={t('finance.import.upload.account')}
              help={t('finance.import.upload.accountHelp')}
              error={accountError}
              required
            >
              <Select
                value={accountId}
                onChange={(event) => {
                  onAccountChange(event.target.value);
                }}
              >
                <option value="">{t('finance.import.upload.accountPlaceholder')}</option>
                {accounts.map((account) => (
                  <option key={account.id} value={account.id}>
                    {account.name}
                  </option>
                ))}
              </Select>
            </Field>

            <Field
              label={t('finance.import.upload.format')}
              help={t('finance.import.upload.formatHelp')}
            >
              <Select
                value={format}
                onChange={(event) => {
                  onFormatChange(event.target.value === 'ofx' ? 'ofx' : 'csv');
                }}
              >
                <option value="csv">{t('finance.import.upload.formatCsvShort')}</option>
                <option value="ofx">{t('finance.import.upload.formatOfxShort')}</option>
              </Select>
            </Field>
          </div>

          <div className="grid gap-2">
            <div
              onDragOver={(event) => {
                event.preventDefault();
                setDragging(true);
              }}
              onDragLeave={() => {
                setDragging(false);
              }}
              onDrop={drop}
              className={cn(
                'grid gap-2 rounded-lg border border-dashed px-4 py-5 text-center',
                dragging ? 'border-action bg-action-soft' : 'border-line-strong bg-surface-2',
              )}
            >
              <FileUp aria-hidden="true" className="mx-auto size-6 text-ink-3" />
              <p className="text-md text-pretty text-ink-2">
                {t('finance.import.upload.dropzone')}
              </p>
              <p className="text-sm text-ink-3">{t('finance.import.upload.hint')}</p>
              <div className="flex flex-wrap justify-center">
                <Button
                  variant="secondary"
                  size="sm"
                  className="max-sm:min-h-11"
                  iconStart={<Upload aria-hidden="true" />}
                  onClick={() => {
                    input.current?.click();
                  }}
                >
                  {file === null
                    ? t('finance.import.upload.choose')
                    : t('finance.import.upload.change')}
                </Button>
              </div>
              <input
                ref={input}
                type="file"
                accept=".csv,.ofx,text/csv,application/x-ofx"
                aria-label={t('finance.import.upload.file')}
                aria-describedby={fileError === undefined ? undefined : 'import-file-error'}
                aria-invalid={fileError === undefined ? undefined : true}
                className="sr-only"
                onChange={pick}
              />
            </div>

            <p role="status" className="text-sm text-ink-2">
              {file === null
                ? t('finance.import.upload.noFile')
                : t('finance.import.upload.selected', {
                    name: fileNameOf(file),
                    size: formatBytes(file.size),
                  })}
            </p>
            {fileError === undefined ? null : (
              <p
                id="import-file-error"
                role="alert"
                className="text-sm font-medium text-danger-ink"
              >
                {fileError}
              </p>
            )}
            {file === null ? null : (
              <p
                className={
                  detectedFormat === null ? 'text-sm text-warning-ink' : 'text-sm text-ink-3'
                }
              >
                {detectedFormat === null
                  ? t('finance.import.upload.formatManual')
                  : t('finance.import.upload.formatDetected', {
                      format:
                        detectedFormat === 'csv'
                          ? t('finance.import.upload.formatCsvShort')
                          : t('finance.import.upload.formatOfxShort'),
                    })}
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <Button type="submit" loading={sending} iconStart={<FileUp aria-hidden="true" />}>
              {sending ? t('finance.import.upload.sending') : t('finance.import.upload.submit')}
            </Button>
          </div>
        </form>
      </Card>
    </section>
  );
}
