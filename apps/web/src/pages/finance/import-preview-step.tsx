import type {
  FinanceCategory,
  FinanceImportPreview,
  FinanceImportPreviewRow,
} from '@cupula/contracts';
import { formatCurrency, formatDate } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { Badge, Button, Card, Checkbox, Input, Select, cn } from '@cupula/ui';
import { ArrowLeft, CheckCheck, TriangleAlert } from 'lucide-react';
import { dayInstant } from './finance-format.ts';
import {
  categoryOptions,
  isRowSelectable,
  rowCategoryKind,
  rowState,
  type RowChoice,
} from './import-model.tsx';

/**
 * Passo 3 — prévia e confirmação (contrato da fase 5, seções 2.9 e 7.3).
 *
 * A tabela traz linha, data, descrição (editável), valor e situação da duplicidade. "Já
 * importado" vem desmarcado e travado, com a explicação ao lado; "provável duplicado" vem
 * desmarcado e pode ser marcado; linha com erro também fica travada e mostra só o número e o
 * motivo — nunca o conteúdo do arquivo (6.3). A categoria sugerida vem escolhida e pode ser
 * trocada. Em 360 px a tabela vira cartões, com o mesmo conteúdo e os mesmos controles.
 */

export interface ImportPreviewStepProps {
  preview: FinanceImportPreview;
  choices: Readonly<Record<number, RowChoice>>;
  categories: readonly FinanceCategory[];
  confirming: boolean;
  onToggleRow: (line: number, include: boolean) => void;
  onToggleAll: (include: boolean) => void;
  onCategory: (line: number, categoryId: string) => void;
  onDescription: (line: number, description: string) => void;
  onConfirm: () => void;
  onBack: () => void;
}

const CELL = 'px-2 py-2 align-top';
const CARD_CELL =
  'max-sm:flex max-sm:items-start max-sm:justify-between max-sm:gap-3 max-sm:px-0 max-sm:py-1 ' +
  'max-sm:before:w-28 max-sm:before:shrink-0 max-sm:before:font-medium max-sm:before:text-ink-3 ' +
  'max-sm:before:content-[attr(data-label)]';

const BADGE_TONES = {
  none: 'neutral',
  probable: 'warning',
  certain: 'info',
  error: 'danger',
} as const;

function RowStateBadge({ row }: { readonly row: FinanceImportPreviewRow }) {
  const t = useT();
  const state = rowState(row);
  return <Badge tone={BADGE_TONES[state]}>{t(`finance.import.preview.states.${state}`)}</Badge>;
}

export function ImportPreviewStep({
  preview,
  choices,
  categories,
  confirming,
  onToggleRow,
  onToggleAll,
  onCategory,
  onDescription,
  onConfirm,
  onBack,
}: ImportPreviewStepProps) {
  const t = useT();
  const selectable = preview.rows.filter(isRowSelectable);
  const selected = selectable.filter((row) => choices[row.line]?.include === true);
  const allSelected = selectable.length > 0 && selected.length === selectable.length;
  const someSelected = selected.length > 0 && !allSelected;
  /*
   * Categoria é obrigatória no servidor para toda linha importada. A prévia valida antes de
   * enviar (QA-5-09): a linha marcada sem categoria ganha a mensagem ao lado e o botão de
   * confirmar fica desabilitado, em vez de a chamada voltar `400`.
   */
  const missingCategory = selected.filter(
    (row) => (choices[row.line]?.categoryId ?? '').length === 0,
  );
  const categoryBlocked = missingCategory.length > 0;

  return (
    <section aria-labelledby="import-preview-title" className="grid min-w-0 gap-4">
      <div className="grid gap-1">
        <h2
          id="import-preview-title"
          tabIndex={-1}
          className="font-display text-xl font-medium text-ink"
        >
          {t('finance.import.preview.title')}
        </h2>
        <p className="text-md text-pretty text-ink-2">{t('finance.import.preview.description')}</p>
      </div>

      <div className="grid gap-1 text-sm">
        <p role="status" className="font-medium text-ink">
          {t('finance.import.preview.summary', {
            count: selected.length,
            total: preview.rows.length,
          })}
        </p>
        {preview.duplicateCount === 0 ? null : (
          <p className="text-ink-3">
            {t('finance.import.preview.duplicates', { count: preview.duplicateCount })}
          </p>
        )}
        {preview.errorCount === 0 ? (
          <p className="text-ink-3">{t('finance.import.preview.noErrors')}</p>
        ) : (
          <p className="text-danger-ink">
            {t('finance.import.preview.errors', { count: preview.errorCount })}
          </p>
        )}
      </div>

      {preview.rows.length === 0 ? (
        <Card>
          <p className="text-sm text-ink-2">{t('finance.import.preview.empty')}</p>
        </Card>
      ) : (
        <Card padding="none">
          <div className="grid gap-3 px-4 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Checkbox
                  aria-label={
                    allSelected
                      ? t('finance.import.preview.unmarkAll')
                      : t('finance.import.preview.markAll')
                  }
                  checked={allSelected ? true : someSelected ? 'indeterminate' : false}
                  disabled={selectable.length === 0}
                  onCheckedChange={(checked) => {
                    onToggleAll(checked === true);
                  }}
                />
                <span className="text-sm font-medium text-ink">
                  {allSelected
                    ? t('finance.import.preview.unmarkAll')
                    : t('finance.import.preview.markAll')}
                </span>
              </div>
              <p className="text-sm text-ink-3">{t('finance.import.preview.lockedHint')}</p>
            </div>
          </div>

          <div className="mt-3">
            <table className="w-full border-collapse text-left text-sm max-sm:block">
              <caption className="sr-only">{t('finance.import.preview.caption')}</caption>
              <thead className="max-sm:sr-only">
                <tr className="border-y border-line-strong">
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.include')}
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.line')}
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.day')}
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.description')}
                  </th>
                  <th scope="col" className="px-2 py-2 text-right font-medium text-ink-2">
                    {t('finance.import.preview.columns.amount')}
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.state')}
                  </th>
                  <th scope="col" className="px-2 py-2 font-medium text-ink-2">
                    {t('finance.import.preview.columns.category')}
                  </th>
                </tr>
              </thead>
              <tbody className="max-sm:grid max-sm:gap-3 max-sm:p-4">
                {preview.rows.map((row) => {
                  const state = rowState(row);
                  const choice = choices[row.line];
                  const include = choice?.include === true;
                  const locked = state === 'certain' || state === 'error';
                  const missing =
                    choice !== undefined && choice.include && choice.categoryId.length === 0;
                  const hintId = `import-row-${String(row.line)}-hint`;
                  const categoryHintId = `import-row-${String(row.line)}-category-hint`;
                  const options = categoryOptions(categories, rowCategoryKind(row));
                  return (
                    <tr
                      key={row.line}
                      className={cn(
                        'border-b border-line align-top last:border-0',
                        'max-sm:block max-sm:rounded-lg max-sm:border max-sm:border-line max-sm:bg-surface max-sm:p-3',
                      )}
                    >
                      <td
                        data-label={t('finance.import.preview.columns.include')}
                        className={cn(CELL, CARD_CELL)}
                      >
                        <Checkbox
                          aria-label={t('finance.import.preview.includeRow', { line: row.line })}
                          checked={include}
                          disabled={locked}
                          aria-describedby={locked || state === 'probable' ? hintId : undefined}
                          onCheckedChange={(checked) => {
                            onToggleRow(row.line, checked === true);
                          }}
                        />
                      </td>
                      <th
                        scope="row"
                        data-label={t('finance.import.preview.columns.line')}
                        className={cn(CELL, CARD_CELL, 'font-normal text-ink-2 tabular-nums')}
                      >
                        {row.line}
                      </th>
                      <td
                        data-label={t('finance.import.preview.columns.day')}
                        className={cn(CELL, CARD_CELL, 'text-ink tabular-nums')}
                      >
                        {row.day === null ? '—' : formatDate(dayInstant(row.day))}
                      </td>
                      <td
                        data-label={t('finance.import.preview.columns.description')}
                        className={cn(CELL, CARD_CELL, 'max-sm:flex-1')}
                      >
                        <Input
                          size="sm"
                          aria-label={t('finance.import.preview.descriptionLabel', {
                            line: row.line,
                          })}
                          maxLength={200}
                          disabled={locked}
                          value={choice?.description ?? ''}
                          onChange={(event) => {
                            onDescription(row.line, event.target.value);
                          }}
                          className="min-w-40 max-sm:min-w-0 max-sm:flex-1"
                        />
                      </td>
                      <td
                        data-label={t('finance.import.preview.columns.amount')}
                        className={cn(
                          CELL,
                          CARD_CELL,
                          'text-right font-medium text-ink tabular-nums max-sm:text-left',
                        )}
                      >
                        {row.amountCents === null ? '—' : formatCurrency(row.amountCents)}
                      </td>
                      <td
                        data-label={t('finance.import.preview.columns.state')}
                        className={cn(CELL, CARD_CELL, 'max-sm:block')}
                      >
                        <div className="grid gap-1">
                          <RowStateBadge row={row} />
                          {state === 'error' ? (
                            <p id={hintId} className="text-xs text-danger-ink">
                              {t('finance.import.preview.errorLine', {
                                line: row.line,
                                reason: t(
                                  `finance.import.preview.rowErrors.${row.error ?? 'invalid_line'}`,
                                ),
                              })}
                            </p>
                          ) : state === 'certain' ? (
                            <p id={hintId} className="text-xs text-ink-3">
                              {t('finance.import.preview.certainLocked')}
                            </p>
                          ) : state === 'probable' ? (
                            <p id={hintId} className="text-xs text-ink-3">
                              {t('finance.import.preview.probableHint')}
                            </p>
                          ) : null}
                        </div>
                      </td>
                      <td
                        data-label={t('finance.import.preview.columns.category')}
                        className={cn(CELL, CARD_CELL)}
                      >
                        <Select
                          size="sm"
                          aria-label={t('finance.import.preview.categoryLabel', { line: row.line })}
                          aria-invalid={missing || undefined}
                          aria-describedby={missing ? categoryHintId : undefined}
                          disabled={locked}
                          value={choice?.categoryId ?? ''}
                          onChange={(event) => {
                            onCategory(row.line, event.target.value);
                          }}
                          className="max-w-56"
                        >
                          <option value="">{t('finance.import.preview.noCategory')}</option>
                          {options.map((option) => (
                            <option key={option.id} value={option.id}>
                              {option.label}
                            </option>
                          ))}
                        </Select>
                        {missing ? (
                          <p
                            id={categoryHintId}
                            className="mt-1 text-xs font-medium text-danger-ink"
                          >
                            {t('finance.import.preview.categoryMissing', { line: row.line })}
                          </p>
                        ) : null}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <Button variant="ghost" iconStart={<ArrowLeft aria-hidden="true" />} onClick={onBack}>
          {t('finance.import.preview.back')}
        </Button>
        <Button
          iconStart={
            selected.length === 0 ? (
              <TriangleAlert aria-hidden="true" />
            ) : (
              <CheckCheck aria-hidden="true" />
            )
          }
          disabled={selected.length === 0 || categoryBlocked}
          loading={confirming}
          onClick={onConfirm}
        >
          {confirming
            ? t('finance.import.preview.confirming')
            : t('finance.import.preview.confirm', { count: selected.length })}
        </Button>
        {selected.length === 0 ? (
          <p className="text-sm text-ink-3">{t('finance.import.preview.confirmEmpty')}</p>
        ) : categoryBlocked ? (
          <p role="alert" className="text-sm font-medium text-danger-ink">
            {t('finance.import.preview.fixCategories', { count: missingCategory.length })}
          </p>
        ) : null}
      </div>
    </section>
  );
}
