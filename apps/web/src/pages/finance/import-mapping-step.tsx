import type { FinanceImportPreview } from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Button, Card, Field, Input, ScrollArea, Select } from '@cupula/ui';
import { AlertCircle, ArrowLeft, ArrowRight } from 'lucide-react';
import { dayInstant } from './finance-format.ts';
import { mappingFromForm, rowState, type MappingForm } from './import-model.tsx';

/**
 * Passo 2 — mapeamento do CSV (contrato da fase 5, seção 2.9).
 *
 * Separador, decimal, formato de data, colunas de data, descrição e valor (ou o par débito e
 * crédito) e as linhas de cabeçalho. O formulário começa do mapeamento salvo da conta, da
 * proposta que o servidor guardou para este arquivo ou de um padrão; ao mudar qualquer campo,
 * a tela reenvia a prévia e as primeiras linhas mostram o resultado na hora. As colunas são
 * mostradas a partir de 1, mas o contrato continua em índice 0.
 */

export interface ImportMappingStepProps {
  form: MappingForm;
  onChange: (patch: Partial<MappingForm>) => void;
  /** O mapeamento atual não fecha: as colunas se repetem. */
  invalid: boolean;
  source: 'saved' | 'server' | 'fallback';
  preview: FinanceImportPreview | null;
  updating: boolean;
  error: string | undefined;
  onRetry: () => void;
  onContinue: () => void;
  onBack: () => void;
}

const SAMPLE_ROWS = 5;

/** Uma coluna do arquivo em número de 1 a 201 (o contrato aceita 0 a 200). */
function ColumnField({
  label,
  value,
  onChange,
}: {
  readonly label: string;
  readonly value: number;
  readonly onChange: (column: number) => void;
}) {
  return (
    <Field label={label}>
      <Input
        type="number"
        inputMode="numeric"
        min={1}
        max={201}
        value={value + 1}
        onChange={(event) => {
          const parsed = Number.parseInt(event.target.value, 10);
          if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 201) onChange(parsed - 1);
        }}
      />
    </Field>
  );
}

export function ImportMappingStep({
  form,
  onChange,
  invalid,
  source,
  preview,
  updating,
  error,
  onRetry,
  onContinue,
  onBack,
}: ImportMappingStepProps) {
  const t = useT();
  const mapping = mappingFromForm(form);
  const rows = preview === null ? [] : preview.rows.slice(0, SAMPLE_ROWS);

  return (
    <section aria-labelledby="import-mapping-title" className="grid min-w-0 gap-4">
      <div className="grid gap-1">
        <h2
          id="import-mapping-title"
          tabIndex={-1}
          className="font-display text-xl font-medium text-ink"
        >
          {t('finance.import.mapping.title')}
        </h2>
        <p className="text-md text-pretty text-ink-2">{t('finance.import.mapping.description')}</p>
      </div>

      {error === undefined ? null : (
        <div role="alert" className="flex flex-wrap items-center gap-3">
          <p className="text-sm font-medium text-danger-ink">{error}</p>
          <Button variant="secondary" size="sm" onClick={onRetry}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      <Card>
        <div className="grid gap-5">
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label={t('finance.import.mapping.separator')}>
              <Select
                value={form.separator}
                onChange={(event) => {
                  const value = event.target.value;
                  onChange({ separator: value === ',' ? ',' : value === '\t' ? '\t' : ';' });
                }}
              >
                <option value=";">{t('finance.import.mapping.separatorSemicolon')}</option>
                <option value=",">{t('finance.import.mapping.separatorComma')}</option>
                <option value={'\t'}>{t('finance.import.mapping.separatorTab')}</option>
              </Select>
            </Field>

            <Field label={t('finance.import.mapping.decimal')}>
              <Select
                value={form.decimal}
                onChange={(event) => {
                  onChange({ decimal: event.target.value === 'dot' ? 'dot' : 'comma' });
                }}
              >
                <option value="comma">{t('finance.import.mapping.decimalComma')}</option>
                <option value="dot">{t('finance.import.mapping.decimalDot')}</option>
              </Select>
            </Field>

            <Field label={t('finance.import.mapping.dateFormat')}>
              <Select
                value={form.dateFormat}
                onChange={(event) => {
                  onChange({
                    dateFormat: event.target.value === 'AAAA-MM-DD' ? 'AAAA-MM-DD' : 'DD/MM/AAAA',
                  });
                }}
              >
                <option value="DD/MM/AAAA">{t('finance.import.mapping.dateFormatBr')}</option>
                <option value="AAAA-MM-DD">{t('finance.import.mapping.dateFormatIso')}</option>
              </Select>
            </Field>
          </div>

          <Field
            label={t('finance.import.mapping.headerRows')}
            help={t('finance.import.mapping.headerRowsHelp')}
          >
            <Input
              type="number"
              inputMode="numeric"
              min={0}
              max={20}
              value={form.headerRows}
              onChange={(event) => {
                const parsed = Number.parseInt(event.target.value, 10);
                if (Number.isInteger(parsed) && parsed >= 0 && parsed <= 20) {
                  onChange({ headerRows: parsed });
                }
              }}
            />
          </Field>

          <fieldset className="grid gap-4">
            <legend className="mb-1 text-md font-medium text-ink">
              {t('finance.import.mapping.columns')}
            </legend>
            <div className="grid gap-5 sm:grid-cols-3">
              <Field
                label={t('finance.import.mapping.dateColumn')}
                help={t('finance.import.mapping.columnsHelp')}
              >
                <Input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={201}
                  value={form.dateColumn + 1}
                  onChange={(event) => {
                    const parsed = Number.parseInt(event.target.value, 10);
                    if (Number.isInteger(parsed) && parsed >= 1 && parsed <= 201) {
                      onChange({ dateColumn: parsed - 1 });
                    }
                  }}
                />
              </Field>

              <ColumnField
                label={t('finance.import.mapping.descriptionColumn')}
                value={form.descriptionColumn}
                onChange={(column) => {
                  onChange({ descriptionColumn: column });
                }}
              />
            </div>

            <div className="grid gap-5 sm:grid-cols-3">
              <Field label={t('finance.import.mapping.valueMode')}>
                <Select
                  value={form.valueMode}
                  onChange={(event) => {
                    onChange({ valueMode: event.target.value === 'pair' ? 'pair' : 'single' });
                  }}
                >
                  <option value="single">{t('finance.import.mapping.valueModeSingle')}</option>
                  <option value="pair">{t('finance.import.mapping.valueModePair')}</option>
                </Select>
              </Field>

              {form.valueMode === 'single' ? (
                <ColumnField
                  label={t('finance.import.mapping.amountColumn')}
                  value={form.amountColumn}
                  onChange={(column) => {
                    onChange({ amountColumn: column });
                  }}
                />
              ) : (
                <>
                  <ColumnField
                    label={t('finance.import.mapping.debitColumn')}
                    value={form.debitColumn}
                    onChange={(column) => {
                      onChange({ debitColumn: column });
                    }}
                  />
                  <ColumnField
                    label={t('finance.import.mapping.creditColumn')}
                    value={form.creditColumn}
                    onChange={(column) => {
                      onChange({ creditColumn: column });
                    }}
                  />
                </>
              )}
            </div>

            {invalid ? (
              <p role="alert" className="text-sm font-medium text-danger-ink">
                {t('finance.import.mapping.invalidColumns')}
              </p>
            ) : null}
          </fieldset>

          <p className="text-sm text-ink-3">
            {source === 'saved'
              ? t('finance.import.mapping.sourceSaved')
              : source === 'server'
                ? t('finance.import.mapping.sourceServer')
                : t('finance.import.mapping.sourceFallback')}
          </p>
        </div>
      </Card>

      <Card>
        <div className="grid min-w-0 gap-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="font-display text-lg font-medium text-ink">
              {t('finance.import.mapping.sample')}
            </h3>
            {updating ? (
              <p role="status" className="text-sm text-ink-3">
                {t('finance.import.mapping.updating')}
              </p>
            ) : null}
          </div>
          {rows.length === 0 ? (
            <p className="text-sm text-ink-3">
              {updating
                ? t('finance.import.mapping.updating')
                : t('finance.import.mapping.sampleEmpty')}
            </p>
          ) : (
            <ScrollArea axis="x" label={t('finance.import.mapping.sample')}>
              <table className="w-full min-w-[32rem] border-collapse text-left text-sm">
                <caption className="sr-only">{t('finance.import.mapping.sample')}</caption>
                <thead>
                  <tr className="border-b border-line-strong">
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.import.mapping.sampleLine')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.import.mapping.sampleDay')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.import.mapping.sampleDescription')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 text-right font-medium text-ink-2">
                      {t('finance.import.mapping.sampleAmount')}
                    </th>
                    <th scope="col" className="px-2 py-1.5 font-medium text-ink-2">
                      {t('finance.import.mapping.sampleState')}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const state = rowState(row);
                    return (
                      <tr key={row.line} className="border-b border-line last:border-0">
                        <th scope="row" className="px-2 py-1.5 font-normal text-ink-2 tabular-nums">
                          {row.line}
                        </th>
                        <td className="px-2 py-1.5 text-ink tabular-nums">
                          {row.day === null ? '—' : formatDate(dayInstant(row.day))}
                        </td>
                        <td className="px-2 py-1.5 text-ink">
                          {row.description === null ? '—' : row.description}
                        </td>
                        <td className="px-2 py-1.5 text-right text-ink tabular-nums">
                          {row.amountCents === null ? '—' : formatCurrency(row.amountCents)}
                        </td>
                        <td className="px-2 py-1.5">
                          {state === 'error' ? (
                            <span className="inline-flex items-center gap-1 text-danger-ink">
                              <AlertCircle aria-hidden="true" className="size-3.5" />
                              {t(`finance.import.preview.rowErrors.${row.error ?? 'invalid_line'}`)}
                            </span>
                          ) : state === 'certain' ? (
                            <span className="text-ink-2">
                              {t('finance.import.preview.states.certain')}
                            </span>
                          ) : state === 'probable' ? (
                            <span className="text-warning-ink">
                              {t('finance.import.preview.states.probable')}
                            </span>
                          ) : (
                            <span className="text-success-ink">
                              {t('finance.import.preview.states.none')}
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </ScrollArea>
          )}
        </div>
      </Card>

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" iconStart={<ArrowLeft aria-hidden="true" />} onClick={onBack}>
          {t('finance.import.mapping.back')}
        </Button>
        <Button
          iconEnd={<ArrowRight aria-hidden="true" />}
          disabled={mapping === null || preview === null || updating || error !== undefined}
          loading={updating}
          onClick={onContinue}
        >
          {t('finance.import.mapping.continue')}
        </Button>
      </div>
    </section>
  );
}
