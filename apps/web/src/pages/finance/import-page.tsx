import type {
  FinanceImportBatch,
  FinanceImportFormat,
  FinanceImportPreview,
} from '@cupula/contracts';
import { formatBytes } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, EmptyState, useToast } from '@cupula/ui';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router';
import { isApiError } from '../../api/client.ts';
import { describeError } from '../../api/feedback.ts';
import { useFinanceAccounts, useFinanceCategories } from '../../api/finance-hooks.ts';
import {
  useCommitFinanceImport,
  usePreviewFinanceImport,
  useUndoFinanceImport,
} from '../../api/finance-import-hooks.ts';
import type { FinanceImportPreviewRequest } from '../../api/finance-import.ts';
import { useDocumentTitle } from '../../shell/document-title.ts';
import { LoadError, LoadingRows } from '../query-state.tsx';
import { ExportCsvPanel } from './export-csv-panel.tsx';
import { ImportMappingStep } from './import-mapping-step.tsx';
import {
  FALLBACK_CSV_MAPPING,
  commitRows,
  formatFromFileName,
  initialChoices,
  isFileTooLarge,
  isRowSelectable,
  mappingFormFrom,
  mappingFromForm,
  mappingSignature,
  type ImportStep,
  type MappingForm,
  type RowChoice,
} from './import-model.tsx';
import { ImportPreviewStep } from './import-preview-step.tsx';
import { ImportResult } from './import-result.tsx';
import { ImportAlert, ImportStepIndicator, type ImportStepItem } from './import-steps.tsx';
import { ImportUploadStep } from './import-upload-step.tsx';

interface FlowAlert {
  readonly tone: 'danger' | 'warning';
  readonly title: string;
  readonly description?: string;
}

type FileProblem = 'missing' | 'too_large' | null;

export function FinanceImportPage() {
  const t = useT();
  useDocumentTitle(t('finance.import.title'));

  const accountsQuery = useFinanceAccounts();
  const categoriesQuery = useFinanceCategories();
  const previewImport = usePreviewFinanceImport();
  const commitImport = useCommitFinanceImport();
  const undoImport = useUndoFinanceImport();
  const { toast } = useToast();

  const [step, setStep] = useState<ImportStep>('upload');
  const [accountId, setAccountId] = useState('');
  const [format, setFormat] = useState<FinanceImportFormat>('csv');
  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState<FileProblem>(null);
  const [accountProblem, setAccountProblem] = useState(false);
  const [mappingForm, setMappingForm] = useState<MappingForm | null>(null);
  const [mappingSource, setMappingSource] = useState<'server' | 'fallback'>('fallback');
  const [mappingError, setMappingError] = useState<string | undefined>(undefined);
  const [preview, setPreview] = useState<FinanceImportPreview | null>(null);
  const [choices, setChoices] = useState<Record<number, RowChoice>>({});
  const [flowAlert, setFlowAlert] = useState<FlowAlert | null>(null);
  const [batch, setBatch] = useState<FinanceImportBatch | null>(null);
  const [undone, setUndone] = useState(false);

  const lastMapping = useRef<string | null>(null);
  const requestSeq = useRef(0);
  const firstRender = useRef(true);

  const accounts = useMemo(() => accountsQuery.data?.items ?? [], [accountsQuery.data]);
  const categories = useMemo(() => categoriesQuery.data?.items ?? [], [categoriesQuery.data]);
  const detectedFormat = file === null ? null : formatFromFileName(file.name);
  const mapping = useMemo(
    () => (mappingForm === null ? null : mappingFromForm(mappingForm)),
    [mappingForm],
  );

  const fetchPreview = useCallback(
    async (request: FinanceImportPreviewRequest): Promise<FinanceImportPreview | null> => {
      const seq = requestSeq.current + 1;
      requestSeq.current = seq;
      const data = await previewImport.mutateAsync(request);
      if (seq !== requestSeq.current) return null;
      setPreview(data);
      setChoices(initialChoices(data));
      return data;
    },
    [previewImport],
  );

  const chooseFile = (next: File | null) => {
    setFile(next);
    setFlowAlert(null);
    setFileProblem(next !== null && isFileTooLarge(next) ? 'too_large' : null);
    const detected = next === null ? null : formatFromFileName(next.name);
    if (detected !== null) setFormat(detected);
  };

  const send = () => {
    const tooLarge = file !== null && isFileTooLarge(file);
    setAccountProblem(accountId === '');
    setFileProblem(file === null ? 'missing' : tooLarge ? 'too_large' : null);
    if (accountId === '' || file === null || tooLarge) return;

    setFlowAlert(null);

    void (async () => {
      try {
        const data = await fetchPreview({ accountId, format, file });
        if (data === null) return;
        if (format === 'ofx') {
          setStep('preview');
          return;
        }
        const effective = data.mapping ?? FALLBACK_CSV_MAPPING;
        setMappingForm(mappingFormFrom(effective));
        setMappingSource(data.mapping === null ? 'fallback' : 'server');
        lastMapping.current = mappingSignature(effective);
        setMappingError(undefined);
        setStep('mapping');
      } catch (error) {
        setFlowAlert({
          tone: 'danger',
          title: t('finance.import.errors.preview'),
          description: describeError(error, t),
        });
      }
    })();
  };

  useEffect(() => {
    if (step !== 'mapping' || file === null || accountId === '' || mapping === null) return;
    const signature = mappingSignature(mapping);
    if (lastMapping.current === signature) return;
    const timer = window.setTimeout(() => {
      lastMapping.current = signature;
      void (async () => {
        try {
          const data = await fetchPreview({ accountId, format: 'csv', file, mapping });
          if (data !== null) setMappingError(undefined);
        } catch (error) {
          setMappingError(describeError(error, t));
        }
      })();
    }, 300);
    return () => {
      window.clearTimeout(timer);
    };
  }, [step, file, accountId, mapping, fetchPreview, t]);

  useEffect(() => {
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    const id =
      batch !== null
        ? 'import-result-title'
        : step === 'upload'
          ? 'import-upload-title'
          : step === 'mapping'
            ? 'import-mapping-title'
            : 'import-preview-title';
    document.getElementById(id)?.focus();
  }, [step, batch]);

  const retryMapping = () => {
    if (file === null || mapping === null) return;
    void (async () => {
      try {
        const data = await fetchPreview({ accountId, format: 'csv', file, mapping });
        if (data === null) return;
        lastMapping.current = mappingSignature(mapping);
        setMappingError(undefined);
      } catch (error) {
        setMappingError(describeError(error, t));
      }
    })();
  };

  const backToUpload = () => {
    setStep('upload');
  };
  const backFromPreview = () => {
    setStep(format === 'csv' && mappingForm !== null ? 'mapping' : 'upload');
  };

  const toggleRow = (line: number, include: boolean) => {
    setChoices((current) => {
      const choice = current[line];
      if (choice === undefined) return current;
      return { ...current, [line]: { ...choice, include } };
    });
  };

  const toggleAll = (include: boolean) => {
    if (preview === null) return;
    setChoices((current) => {
      const next: Record<number, RowChoice> = { ...current };
      for (const row of preview.rows) {
        const choice = next[row.line];
        if (choice !== undefined && isRowSelectable(row)) next[row.line] = { ...choice, include };
      }
      return next;
    });
  };

  const chooseCategory = (line: number, categoryId: string) => {
    setChoices((current) => {
      const choice = current[line];
      if (choice === undefined) return current;
      return { ...current, [line]: { ...choice, categoryId } };
    });
  };

  const editDescription = (line: number, description: string) => {
    setChoices((current) => {
      const choice = current[line];
      if (choice === undefined) return current;
      return { ...current, [line]: { ...choice, description } };
    });
  };

  const confirm = () => {
    if (preview === null) return;
    const rows = commitRows(preview, choices);
    if (!rows.some((row) => row.include)) return;
    if (rows.some((row) => row.include && row.categoryId === undefined)) return;
    commitImport.mutate(
      { previewToken: preview.previewToken, rows: [...rows] },
      {
        onSuccess: (created) => {
          setBatch(created);
          setUndone(false);
          setPreview(null);
          setChoices({});
          setMappingForm(null);
          setFlowAlert(null);
        },
        onError: (error) => {
          setBatch(null);
          setPreview(null);
          setChoices({});
          setMappingForm(null);
          setStep('upload');
          if (isApiError(error) && error.status === 409) {
            setFlowAlert({ tone: 'warning', title: t('finance.import.errors.previewExpired') });
          } else {
            setFlowAlert({
              tone: 'danger',
              title: t('finance.import.errors.commit'),
              description: describeError(error, t),
            });
          }
        },
      },
    );
  };

  const undoBatch = () => {
    if (batch === null) return;
    undoImport.mutate(batch.id, {
      onSuccess: () => {
        setUndone(true);
      },
      onError: (error) => {
        toast({
          tone: 'danger',
          title: t('finance.import.errors.undo'),
          description: describeError(error, t),
        });
      },
    });
  };

  const again = () => {
    setBatch(null);
    setUndone(false);
    setStep('upload');
    setFile(null);
    setFileProblem(null);
    setMappingForm(null);
    setMappingError(undefined);
    setPreview(null);
    setChoices({});
    setFlowAlert(null);
    setFormat('csv');
    lastMapping.current = null;
  };

  if (accountsQuery.isPending || categoriesQuery.isPending) {
    return <LoadingRows label={t('finance.import.loading')} rows={4} />;
  }
  if (accountsQuery.isError) {
    return (
      <LoadError
        title={t('finance.import.loadFailed')}
        error={accountsQuery.error}
        onRetry={() => {
          void accountsQuery.refetch();
        }}
      />
    );
  }
  if (categoriesQuery.isError) {
    return (
      <LoadError
        title={t('finance.import.loadFailed')}
        error={categoriesQuery.error}
        onRetry={() => {
          void categoriesQuery.refetch();
        }}
      />
    );
  }

  const steps: readonly ImportStepItem[] =
    format === 'csv'
      ? [
          { key: 'upload', label: t('finance.import.steps.upload') },
          { key: 'mapping', label: t('finance.import.steps.mapping') },
          { key: 'preview', label: t('finance.import.steps.preview') },
        ]
      : [
          { key: 'upload', label: t('finance.import.steps.upload') },
          { key: 'preview', label: t('finance.import.steps.preview') },
        ];
  const reachable: readonly ImportStep[] =
    step === 'preview' && format === 'csv' && mappingForm !== null
      ? ['upload', 'mapping']
      : step === 'preview' || step === 'mapping'
        ? ['upload']
        : [];

  const fileError =
    fileProblem === 'missing'
      ? t('finance.import.upload.fileRequired')
      : fileProblem === 'too_large' && file !== null
        ? t('finance.import.upload.tooLarge', { size: formatBytes(file.size) })
        : undefined;
  const alert =
    flowAlert === null ? null : (
      <ImportAlert
        tone={flowAlert.tone}
        title={flowAlert.title}
        description={flowAlert.description}
      />
    );

  const importContent =
    batch !== null ? (
      <ImportResult
        batch={batch}
        undone={undone}
        undoing={undoImport.isPending}
        onUndo={undoBatch}
        onAgain={again}
      />
    ) : accounts.length === 0 ? (
      <EmptyState
        title={t('finance.import.upload.noAccounts.title')}
        description={t('finance.import.upload.noAccounts.description')}
        action={
          <Button asChild variant="secondary">
            <Link to="/financas/contas">{t('finance.import.upload.noAccounts.action')}</Link>
          </Button>
        }
      />
    ) : step === 'mapping' && mappingForm !== null && preview !== null ? (
      <ImportMappingStep
        form={mappingForm}
        onChange={(patch) => {
          setMappingForm((current) => (current === null ? current : { ...current, ...patch }));
        }}
        invalid={mapping === null}
        source={mappingSource}
        preview={preview}
        updating={previewImport.isPending}
        error={mappingError}
        onRetry={retryMapping}
        onContinue={() => {
          setStep('preview');
        }}
        onBack={backToUpload}
      />
    ) : step === 'preview' && preview !== null ? (
      <ImportPreviewStep
        preview={preview}
        choices={choices}
        categories={categories}
        confirming={commitImport.isPending}
        onToggleRow={toggleRow}
        onToggleAll={toggleAll}
        onCategory={chooseCategory}
        onDescription={editDescription}
        onConfirm={confirm}
        onBack={backFromPreview}
      />
    ) : (
      <ImportUploadStep
        accounts={accounts}
        accountId={accountId}
        onAccountChange={(id) => {
          setAccountId(id);
          setAccountProblem(false);
        }}
        format={format}
        onFormatChange={setFormat}
        detectedFormat={detectedFormat}
        file={file}
        onFileChange={chooseFile}
        accountError={accountProblem ? t('finance.import.upload.accountRequired') : undefined}
        fileError={fileError}
        sending={previewImport.isPending}
        alert={alert}
        onSubmit={send}
      />
    );

  return (
    <div className="grid min-w-0 gap-10">
      <div className="grid min-w-0 gap-4">
        {batch === null ? (
          <ImportStepIndicator
            label={t('finance.import.steps.label')}
            steps={steps}
            current={step}
            reachable={reachable}
            onGo={(target) => {
              if (target === 'upload') backToUpload();
              else if (target === 'mapping') setStep('mapping');
              else setStep('preview');
            }}
          />
        ) : null}
        {importContent}
      </div>

      <ExportCsvPanel accounts={accounts} categories={categories} />
    </div>
  );
}
