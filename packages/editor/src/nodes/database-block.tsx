import { EDITOR_DATABASE_VIEWS, LIMITS, NOTE_DB_LIMITS } from '@cupula/contracts';
import type {
  EditorDatabaseView,
  FileMeta,
  NoteDbField,
  NoteDbFieldInput,
  NoteDbFieldType,
  NoteDbRow,
  NoteDbSelectOption,
  NoteDbValue,
} from '@cupula/contracts';
import { t } from '@cupula/i18n';
import type { MessageKey } from '@cupula/i18n';
import { useT } from '@cupula/i18n/react';
import { mergeAttributes, Node } from '@tiptap/core';
import type { Node as ProseMirrorNode } from '@tiptap/pm/model';
import type { NodeViewProps } from '@tiptap/react';
import { NodeViewWrapper, ReactNodeViewRenderer } from '@tiptap/react';
import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, SubmitEventHandler } from 'react';

import { readStringAttribute } from './attributes.ts';
import {
  cellTextOf,
  defaultTitleField,
  fieldInputOf,
  fieldKeyFromLabel,
  FIELD_TYPE_ORDER,
  groupRows,
  parseCellText,
  sortFields,
  sortRows,
  withPositions,
} from './database-fields.ts';
import type { RowGroup } from './database-fields.ts';
import type { NoteFileResolver } from './file-info.ts';
import { createNoteNodeLiveOptions } from './live-options.ts';
import type { NoteDatabaseApi, NoteNodeLiveOptions } from './live-options.ts';

/**
 * Bloco `databaseBlock` (contrato da fase 1, seções 2.3, 4.5, 5.3, 7.5 e 7.6; QA-1-05).
 *
 * O documento guarda **só** a configuração de exibição (`blockId`, `view`, `title`, `groupField`,
 * `sortField` e `sortDir`). Campos e linhas vivem em `note_db_fields`/`note_db_rows` e chegam por
 * `databaseApi`, injetada pela tela: o pacote do editor não importa `@cupula/domain`, servidor nem
 * a API do app. Editar célula chama a API e **não** regrava o documento; trocar visão, ordenação ou
 * agrupamento muda o nó (configuração), como manda a 2.3.
 *
 * Acessibilidade (7.5): a tabela é `role="grid"` com `aria-rowcount`/`aria-colcount` e `<th>`
 * reais; cada célula editável é um controle rotulado pelo campo e pela linha; as visões, os
 * campos e o quadro têm nomes acessíveis e funcionam por teclado. Celular (7.6): a rolagem fica
 * contida no bloco (`.note-database__scroll`), nunca na página.
 *
 * R8: sete tipos de campo e quatro visões; nada de fórmula, relação ou automação.
 */

const VIEW_LABEL_KEYS = {
  table: 'editor.database.views.table',
  list: 'editor.database.views.list',
  gallery: 'editor.database.views.gallery',
  board: 'editor.database.views.board',
} as const satisfies Readonly<Record<EditorDatabaseView, MessageKey>>;

const FIELD_TYPE_LABEL_KEYS = {
  text: 'editor.database.fieldTypes.text',
  number: 'editor.database.fieldTypes.number',
  date: 'editor.database.fieldTypes.date',
  checkbox: 'editor.database.fieldTypes.checkbox',
  select: 'editor.database.fieldTypes.select',
  url: 'editor.database.fieldTypes.url',
  file: 'editor.database.fieldTypes.file',
} as const satisfies Readonly<Record<NoteDbFieldType, MessageKey>>;

/** Visão válida do contrato; fora dela, tabela (defesa para HTML colado). */
export function isDatabaseView(value: string | null): value is EditorDatabaseView {
  if (value === null) return false;
  return EDITOR_DATABASE_VIEWS.some((view) => view === value);
}

function databaseViewOf(node: ProseMirrorNode): EditorDatabaseView {
  const view = readStringAttribute(node.attrs, 'view');
  return isDatabaseView(view) ? view : 'table';
}

const FIELD_KEY_PATTERN = /^[a-z][a-z0-9_]{0,39}$/;

/** Chave de campo válida do contrato (seção 3.1); fora da regra, o atributo não entra. */
function readFieldKey(value: string | null): string | null {
  return value !== null && FIELD_KEY_PATTERN.test(value) ? value : null;
}

/** Título do bloco limitado ao teto do contrato. */
function readDatabaseTitle(value: string | null): string | undefined {
  if (value === null) return undefined;
  return value.slice(0, 120);
}

function readSortDir(value: string | null): 'asc' | 'desc' {
  return value === 'desc' ? 'desc' : 'asc';
}

export interface DatabaseBlockOptions {
  readonly HTMLAttributes: Record<string, string>;
  /** Campos e linhas (API injetada pela tela); sem ela o bloco mostra só a configuração. */
  readonly databaseApi?: NoteDatabaseApi | undefined;
  /** Suporte estável das opções que mudam sem recriar o editor. */
  readonly liveOptions?: NoteNodeLiveOptions | undefined;
}

/* ------------------------------------------------------------------------------------------------
 * Célula: um controle por tipo de campo (4.5), com o mesmo nome acessível em todas as visões.
 * ---------------------------------------------------------------------------------------------- */

interface DatabaseCellProps {
  readonly field: NoteDbField;
  readonly row: NoteDbRow;
  readonly rowIndex: number;
  readonly editable: boolean;
  readonly resolveFile: NoteFileResolver | undefined;
  /** Upload pelo caminho dos anexos da nota; sem ele, o campo Arquivo mostra o id em texto. */
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
  readonly onCommit: (value: NoteDbValue) => Promise<boolean>;
}

function DatabaseCell({
  field,
  row,
  rowIndex,
  editable,
  resolveFile,
  uploadFile,
  onCommit,
}: DatabaseCellProps) {
  const t = useT();
  const value = row.values[field.key];
  const label = t('editor.database.cell', { field: field.label, row: String(rowIndex + 1) });
  // O controle de texto guarda o rascunho até o blur/Enter; o valor gravado é a referência para
  // não enviar PATCH à toa. O componente é remontado quando o tipo do campo muda (key no pai).
  const [text, setText] = useState(() => cellTextOf(field, value));
  const [invalid, setInvalid] = useState(false);

  const save = useCallback(async (): Promise<void> => {
    const parsed = parseCellText(field, text);
    if (!parsed.ok) {
      setInvalid(true);
      return;
    }
    setInvalid(false);
    if (parsed.value === (value ?? null)) return;
    const saved = await onCommit(parsed.value);
    if (!saved) setText(cellTextOf(field, value));
  }, [field, onCommit, text, value]);

  if (field.fieldType === 'checkbox') {
    return (
      <input
        type="checkbox"
        className="note-database__checkbox"
        aria-label={label}
        checked={value === true}
        disabled={!editable}
        onChange={(event) => {
          void onCommit(event.currentTarget.checked);
        }}
      />
    );
  }

  if (field.fieldType === 'select') {
    const options = field.options ?? [];
    const current =
      typeof value === 'string' && options.some((item) => item.id === value) ? value : '';
    const selectedLabel =
      options.find((item) => item.id === current)?.label ?? t('editor.database.noValue');
    return (
      <select
        className="note-database__select"
        aria-label={label}
        title={selectedLabel}
        value={current}
        disabled={!editable}
        onChange={(event) => {
          const next = event.currentTarget.value;
          void onCommit(next.length === 0 ? null : next);
        }}
      >
        <option value="">{t('editor.database.noValue')}</option>
        {options.map((option) => (
          <option key={option.id} value={option.id}>
            {option.label}
          </option>
        ))}
      </select>
    );
  }

  if (field.fieldType === 'file') {
    return (
      <FileCell
        field={field}
        label={label}
        rowIndex={rowIndex}
        value={value}
        editable={editable}
        resolveFile={resolveFile}
        uploadFile={uploadFile}
        onCommit={onCommit}
      />
    );
  }

  const inputType =
    field.fieldType === 'number'
      ? 'number'
      : field.fieldType === 'date'
        ? 'date'
        : field.fieldType === 'url'
          ? 'url'
          : 'text';

  return (
    <span className="note-database__cell">
      <input
        type={inputType}
        className="note-database__input"
        aria-label={label}
        aria-invalid={invalid ? true : undefined}
        // Com a coluna mais estreita, o valor é cortado com reticências; o `title` guarda o
        // valor inteiro para quem precisa conferir sem entrar na edição (QA-1-14).
        title={text.length > 0 ? text : undefined}
        value={text}
        disabled={!editable}
        onChange={(event) => {
          setText(event.currentTarget.value);
          if (invalid) setInvalid(false);
        }}
        onBlur={() => {
          void save();
        }}
        onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          void save();
        }}
      />
      {invalid ? (
        <span className="note-database__cell-error">{t('editor.database.invalidValue')}</span>
      ) : null}
    </span>
  );
}

interface FileCellProps {
  readonly field: NoteDbField;
  readonly label: string;
  readonly rowIndex: number;
  readonly value: NoteDbValue | undefined;
  readonly editable: boolean;
  readonly resolveFile: NoteFileResolver | undefined;
  readonly uploadFile: ((file: File) => Promise<FileMeta>) | undefined;
  readonly onCommit: (value: NoteDbValue) => Promise<boolean>;
}

/**
 * Célula do campo `file` (QA-1-15).
 *
 * Com `uploadFile` (a nota real injeta o upload com `pageId`), a pessoa escolhe um arquivo pelo
 * botão, o upload vira anexo da nota e o id é gravado na linha. Sem ele — modelo e leitura — fica
 * o texto com o id, que era o único caminho antes.
 */
function FileCell({
  field,
  label,
  rowIndex,
  value,
  editable,
  resolveFile,
  uploadFile,
  onCommit,
}: FileCellProps) {
  const t = useT();
  const currentId = typeof value === 'string' && value.length > 0 ? value : '';
  const info = currentId.length > 0 ? (resolveFile?.(currentId) ?? null) : null;
  const [justUploaded, setJustUploaded] = useState<{
    readonly id: string;
    readonly name: string;
  } | null>(null);
  const [uploading, setUploading] = useState(false);
  const [uploadFailed, setUploadFailed] = useState(false);
  const [text, setText] = useState(() => cellTextOf(field, value));
  const input = useRef<HTMLInputElement>(null);

  const uploadedName =
    justUploaded !== null && justUploaded.id === currentId ? justUploaded.name : null;
  const name = uploadedName ?? info?.name ?? null;

  const choose = async (file: File | null): Promise<void> => {
    if (file === null || uploadFile === undefined) return;
    setUploading(true);
    setUploadFailed(false);
    try {
      const meta = await uploadFile(file);
      const saved = await onCommit(meta.id);
      if (saved) {
        setJustUploaded({ id: meta.id, name: meta.originalName });
        setText('');
      } else {
        setUploadFailed(true);
      }
    } catch {
      setUploadFailed(true);
    } finally {
      setUploading(false);
    }
  };

  if (!editable) {
    return (
      <span className="note-database__cell note-database__cell--file">
        <span className="note-database__file-name" title={name ?? ''}>
          {name ?? t('editor.database.noValue')}
        </span>
      </span>
    );
  }

  if (uploadFile === undefined) {
    return (
      <span className="note-database__cell">
        <input
          type="text"
          className="note-database__input"
          aria-label={label}
          title={text.length > 0 ? text : undefined}
          value={text}
          onChange={(event) => {
            setText(event.currentTarget.value);
          }}
          onBlur={() => {
            const parsed = parseCellText(field, text);
            if (parsed.ok) void onCommit(parsed.value);
          }}
          onKeyDown={(event: ReactKeyboardEvent<HTMLInputElement>) => {
            if (event.key !== 'Enter') return;
            event.preventDefault();
            const parsed = parseCellText(field, text);
            if (parsed.ok) void onCommit(parsed.value);
          }}
        />
        {name === null ? null : (
          <span className="note-database__file-name" title={name}>
            {name}
          </span>
        )}
      </span>
    );
  }

  return (
    <span className="note-database__cell note-database__cell--file">
      <input
        ref={input}
        type="file"
        className="note-database__file-input"
        aria-hidden="true"
        tabIndex={-1}
        onChange={(event) => {
          const file = event.currentTarget.files?.[0] ?? null;
          event.currentTarget.value = '';
          void choose(file);
        }}
      />
      <button
        type="button"
        className="note-database__button"
        aria-label={t('editor.database.chooseFileFor', {
          field: field.label,
          row: String(rowIndex + 1),
        })}
        disabled={uploading}
        onClick={() => {
          input.current?.click();
        }}
      >
        {name === null ? t('editor.database.chooseFile') : t('editor.database.changeFile')}
      </button>
      <span className="note-database__file-name" title={name ?? ''}>
        {name ?? t('editor.database.noValue')}
      </span>
      {uploading ? (
        <span role="status" className="note-database__cell-status">
          {t('editor.database.uploadingFile')}
        </span>
      ) : null}
      {uploadFailed ? (
        <span className="note-database__cell-error">{t('editor.database.uploadFileFailed')}</span>
      ) : null}
    </span>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Painel de campos: criar, renomear, trocar tipo, reordenar, remover e editar opções de seleção.
 * ---------------------------------------------------------------------------------------------- */

interface FieldPanelProps {
  readonly panelId: string;
  readonly fields: readonly NoteDbField[];
  readonly busy: boolean;
  readonly onAdd: (label: string, fieldType: NoteDbFieldType) => Promise<boolean>;
  readonly onRename: (field: NoteDbField, label: string) => Promise<boolean>;
  readonly onChangeType: (field: NoteDbField, fieldType: NoteDbFieldType) => Promise<boolean>;
  readonly onMove: (field: NoteDbField, offset: number) => Promise<boolean>;
  readonly onRemove: (field: NoteDbField) => Promise<boolean>;
  readonly onOptions: (
    field: NoteDbField,
    options: readonly NoteDbSelectOption[],
  ) => Promise<boolean>;
}

function DatabaseFieldPanel({
  panelId,
  fields,
  busy,
  onAdd,
  onRename,
  onChangeType,
  onMove,
  onRemove,
  onOptions,
}: FieldPanelProps) {
  const t = useT();
  const [newLabel, setNewLabel] = useState('');
  const [newType, setNewType] = useState<NoteDbFieldType>('text');
  const atLimit = fields.length >= NOTE_DB_LIMITS.fieldsPerBlock;

  const submitNew: SubmitEventHandler<HTMLFormElement> = (event) => {
    event.preventDefault();
    const label = newLabel.trim();
    if (label.length === 0) return;
    void onAdd(label, newType).then((saved) => {
      if (saved) setNewLabel('');
    });
  };

  const renameWith = (field: NoteDbField, element: HTMLInputElement): void => {
    const label = element.value.trim();
    if (label.length === 0) {
      element.value = field.label;
      return;
    }
    if (label === field.label) return;
    void onRename(field, label).then((saved) => {
      if (!saved) element.value = field.label;
    });
  };

  const optionsOf = (field: NoteDbField): readonly NoteDbSelectOption[] => field.options ?? [];

  const addOption = (field: NoteDbField): void => {
    const options = optionsOf(field);
    const label = t('editor.database.optionDefault', { number: String(options.length + 1) });
    void onOptions(field, [...options, { id: globalThis.crypto.randomUUID(), label, color: null }]);
  };

  const renameOption = (field: NoteDbField, optionId: string, element: HTMLInputElement): void => {
    const option = optionsOf(field).find((item) => item.id === optionId);
    if (option === undefined) return;
    const label = element.value.trim().slice(0, 120);
    if (label.length === 0) {
      element.value = option.label;
      return;
    }
    if (label === option.label) return;
    void onOptions(
      field,
      optionsOf(field).map((item) => (item.id === optionId ? { ...item, label } : item)),
    );
  };

  const removeOption = (field: NoteDbField, optionId: string): void => {
    void onOptions(
      field,
      optionsOf(field).filter((item) => item.id !== optionId),
    );
  };

  return (
    <section
      id={panelId}
      className="note-database__fields"
      aria-label={t('editor.database.fieldsLabel')}
    >
      <ul className="note-database__field-list">
        {fields.map((field, index) => (
          <li key={field.key} className="note-database__field">
            <div className="note-database__field-row">
              <input
                type="text"
                className="note-database__input note-database__field-label"
                aria-label={t('editor.database.fieldLabelFor', { field: field.label })}
                defaultValue={field.label}
                maxLength={120}
                disabled={busy}
                onBlur={(event) => {
                  renameWith(field, event.currentTarget);
                }}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter') return;
                  event.preventDefault();
                  renameWith(field, event.currentTarget);
                }}
              />
              <select
                className="note-database__select"
                aria-label={t('editor.database.fieldTypeFor', { field: field.label })}
                value={field.fieldType}
                disabled={busy}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  const fieldType = FIELD_TYPE_ORDER.find((item) => item === next);
                  if (fieldType === undefined) return;
                  void onChangeType(field, fieldType);
                }}
              >
                {FIELD_TYPE_ORDER.map((fieldType) => (
                  <option key={fieldType} value={fieldType}>
                    {t(FIELD_TYPE_LABEL_KEYS[fieldType])}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="note-database__button note-database__icon-button"
                aria-label={t('editor.database.moveFieldUp', { field: field.label })}
                disabled={busy || index === 0}
                onClick={() => {
                  void onMove(field, -1);
                }}
              >
                ↑
              </button>
              <button
                type="button"
                className="note-database__button note-database__icon-button"
                aria-label={t('editor.database.moveFieldDown', { field: field.label })}
                disabled={busy || index === fields.length - 1}
                onClick={() => {
                  void onMove(field, 1);
                }}
              >
                ↓
              </button>
              <button
                type="button"
                className="note-database__button"
                aria-label={t('editor.database.removeField', { field: field.label })}
                disabled={busy}
                onClick={() => {
                  void onRemove(field);
                }}
              >
                {t('editor.database.remove')}
              </button>
            </div>
            {field.fieldType === 'select' ? (
              <ul
                className="note-database__option-list"
                aria-label={t('editor.database.optionsLabel', { field: field.label })}
              >
                {optionsOf(field).map((option) => (
                  <li key={option.id} className="note-database__option">
                    <input
                      type="text"
                      className="note-database__input"
                      aria-label={t('editor.database.optionLabelFor', { option: option.label })}
                      defaultValue={option.label}
                      maxLength={120}
                      disabled={busy}
                      onBlur={(event) => {
                        renameOption(field, option.id, event.currentTarget);
                      }}
                      onKeyDown={(event) => {
                        if (event.key !== 'Enter') return;
                        event.preventDefault();
                        renameOption(field, option.id, event.currentTarget);
                      }}
                    />
                    <button
                      type="button"
                      className="note-database__button"
                      aria-label={t('editor.database.removeOption', { option: option.label })}
                      disabled={busy}
                      onClick={() => {
                        removeOption(field, option.id);
                      }}
                    >
                      {t('editor.database.remove')}
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    className="note-database__button"
                    aria-label={t('editor.database.addOption', { field: field.label })}
                    disabled={busy || optionsOf(field).length >= LIMITS.dbSelectOptions}
                    onClick={() => {
                      addOption(field);
                    }}
                  >
                    {t('editor.database.addOptionShort')}
                  </button>
                </li>
              </ul>
            ) : null}
          </li>
        ))}
      </ul>

      <form className="note-database__field-form" onSubmit={submitNew}>
        <input
          type="text"
          className="note-database__input"
          aria-label={t('editor.database.newFieldLabel')}
          placeholder={t('editor.database.newFieldPlaceholder')}
          value={newLabel}
          maxLength={120}
          disabled={busy || atLimit}
          onChange={(event) => {
            setNewLabel(event.currentTarget.value);
          }}
        />
        <select
          className="note-database__select"
          aria-label={t('editor.database.newFieldType')}
          value={newType}
          disabled={busy || atLimit}
          onChange={(event) => {
            const next = event.currentTarget.value;
            const fieldType = FIELD_TYPE_ORDER.find((item) => item === next);
            if (fieldType !== undefined) setNewType(fieldType);
          }}
        >
          {FIELD_TYPE_ORDER.map((fieldType) => (
            <option key={fieldType} value={fieldType}>
              {t(FIELD_TYPE_LABEL_KEYS[fieldType])}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="note-database__button note-database__button--primary"
          disabled={busy || atLimit || newLabel.trim().length === 0}
        >
          {t('editor.database.addField')}
        </button>
      </form>

      {atLimit ? (
        <p className="note-database__hint">
          {t('editor.database.fieldsLimit', { max: String(NOTE_DB_LIMITS.fieldsPerBlock) })}
        </p>
      ) : null}
    </section>
  );
}

/* ------------------------------------------------------------------------------------------------
 * Visões
 * ---------------------------------------------------------------------------------------------- */

interface RowsViewProps {
  readonly fields: readonly NoteDbField[];
  readonly rows: readonly NoteDbRow[];
  readonly editable: boolean;
  readonly resolveFile: NoteFileResolver | undefined;
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
  readonly onCommit: (row: NoteDbRow, field: NoteDbField, value: NoteDbValue) => Promise<boolean>;
  readonly onDelete: (row: NoteDbRow) => void;
  readonly onAddRow: (values: Readonly<Record<string, NoteDbValue>>) => void;
}

function DeleteRowButton(props: {
  readonly row: NoteDbRow;
  readonly index: number;
  readonly disabled?: boolean;
  readonly onDelete: (row: NoteDbRow) => void;
}) {
  const t = useT();
  return (
    <button
      type="button"
      className="note-database__button note-database__delete"
      aria-label={t('editor.database.deleteRow', { row: String(props.index + 1) })}
      disabled={props.disabled ?? false}
      onClick={() => {
        props.onDelete(props.row);
      }}
    >
      {t('editor.database.remove')}
    </button>
  );
}

function DatabaseTable({
  fields,
  rows,
  editable,
  resolveFile,
  uploadFile,
  onCommit,
  onDelete,
}: RowsViewProps) {
  const t = useT();

  return (
    <div className="note-database__scroll">
      <table
        className="note-database__table"
        role="grid"
        aria-rowcount={rows.length + 1}
        aria-colcount={fields.length + 1}
        aria-label={t('editor.database.tableLabel')}
      >
        <colgroup>
          {fields.map((field) => (
            <col
              key={field.key}
              className={`note-database__col note-database__col--${field.fieldType}`}
            />
          ))}
          <col className="note-database__col note-database__col--actions" />
        </colgroup>
        <thead>
          <tr>
            {fields.map((field) => (
              <th key={field.key} scope="col" data-field-type={field.fieldType}>
                {field.label}
              </th>
            ))}
            <th scope="col" className="note-database__actions-head">
              {t('editor.database.actions')}
            </th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, rowIndex) => (
            <tr key={row.id}>
              {fields.map((field) => (
                <td key={field.key} data-field-type={field.fieldType}>
                  <DatabaseCell
                    key={`${field.key}:${field.fieldType}`}
                    field={field}
                    row={row}
                    rowIndex={rowIndex}
                    editable={editable}
                    resolveFile={resolveFile}
                    uploadFile={uploadFile}
                    onCommit={(value) => onCommit(row, field, value)}
                  />
                </td>
              ))}
              <td className="note-database__actions-cell">
                <DeleteRowButton
                  row={row}
                  index={rowIndex}
                  disabled={!editable}
                  onDelete={onDelete}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RowFieldList(props: {
  readonly fields: readonly NoteDbField[];
  readonly row: NoteDbRow;
  readonly rowIndex: number;
  readonly editable: boolean;
  readonly resolveFile: NoteFileResolver | undefined;
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
  readonly onCommit: (row: NoteDbRow, field: NoteDbField, value: NoteDbValue) => Promise<boolean>;
}) {
  return (
    <dl className="note-database__row-fields">
      {props.fields.map((field) => (
        <div key={field.key} className="note-database__row-field">
          <dt>{field.label}</dt>
          <dd>
            <DatabaseCell
              key={`${field.key}:${field.fieldType}`}
              field={field}
              row={props.row}
              rowIndex={props.rowIndex}
              editable={props.editable}
              resolveFile={props.resolveFile}
              uploadFile={props.uploadFile}
              onCommit={(value) => props.onCommit(props.row, field, value)}
            />
          </dd>
        </div>
      ))}
    </dl>
  );
}

function DatabaseList({
  fields,
  rows,
  editable,
  resolveFile,
  uploadFile,
  onCommit,
  onDelete,
}: RowsViewProps) {
  const t = useT();

  return (
    <ul className="note-database__list" aria-label={t('editor.database.listLabel')}>
      {rows.map((row, rowIndex) => (
        <li key={row.id} className="note-database__list-item">
          <div className="note-database__row-head">
            <span className="note-database__row-label">
              {t('editor.database.rowLabel', { row: String(rowIndex + 1) })}
            </span>
            {editable ? <DeleteRowButton row={row} index={rowIndex} onDelete={onDelete} /> : null}
          </div>
          <RowFieldList
            fields={fields}
            row={row}
            rowIndex={rowIndex}
            editable={editable}
            resolveFile={resolveFile}
            uploadFile={uploadFile}
            onCommit={onCommit}
          />
        </li>
      ))}
    </ul>
  );
}

function DatabaseGallery({
  fields,
  rows,
  editable,
  resolveFile,
  uploadFile,
  onCommit,
  onDelete,
}: RowsViewProps) {
  const t = useT();
  const [titleField, ...rest] = fields;

  return (
    <ul className="note-database__gallery" aria-label={t('editor.database.galleryLabel')}>
      {rows.map((row, rowIndex) => (
        <li key={row.id} className="note-database__card">
          <div className="note-database__row-head">
            <span className="note-database__row-label">
              {t('editor.database.rowLabel', { row: String(rowIndex + 1) })}
            </span>
            {editable ? <DeleteRowButton row={row} index={rowIndex} onDelete={onDelete} /> : null}
          </div>
          {titleField === undefined ? null : (
            <DatabaseCell
              key={`${titleField.key}:${titleField.fieldType}`}
              field={titleField}
              row={row}
              rowIndex={rowIndex}
              editable={editable}
              resolveFile={resolveFile}
              uploadFile={uploadFile}
              onCommit={(value) => onCommit(row, titleField, value)}
            />
          )}
          <RowFieldList
            fields={rest}
            row={row}
            rowIndex={rowIndex}
            editable={editable}
            resolveFile={resolveFile}
            uploadFile={uploadFile}
            onCommit={onCommit}
          />
        </li>
      ))}
    </ul>
  );
}

function BoardColumn(props: {
  readonly group: RowGroup;
  readonly groupField: NoteDbField | undefined;
  readonly fields: readonly NoteDbField[];
  readonly editable: boolean;
  readonly resolveFile: NoteFileResolver | undefined;
  readonly uploadFile?: ((file: File) => Promise<FileMeta>) | undefined;
  readonly onCommit: (row: NoteDbRow, field: NoteDbField, value: NoteDbValue) => Promise<boolean>;
  readonly onDelete: (row: NoteDbRow) => void;
  readonly onAddRow: (values: Readonly<Record<string, NoteDbValue>>) => void;
}) {
  const t = useT();
  const label = props.group.option?.label ?? t('editor.database.groupUnassigned');
  const groupField = props.groupField;

  return (
    <section className="note-database__board-column" aria-label={label}>
      <h4 className="note-database__board-title">
        {label}
        <span className="note-database__board-count">{props.group.rows.length}</span>
      </h4>
      <ul className="note-database__board-list">
        {props.group.rows.map((row, rowIndex) => (
          <li key={row.id} className="note-database__board-card">
            <div className="note-database__row-head">
              <span className="note-database__row-label">
                {t('editor.database.rowLabel', { row: String(rowIndex + 1) })}
              </span>
              {props.editable ? (
                <DeleteRowButton row={row} index={rowIndex} onDelete={props.onDelete} />
              ) : null}
            </div>
            <RowFieldList
              fields={props.fields}
              row={row}
              rowIndex={rowIndex}
              editable={props.editable}
              resolveFile={props.resolveFile}
              uploadFile={props.uploadFile}
              onCommit={props.onCommit}
            />
          </li>
        ))}
      </ul>
      {props.editable && groupField !== undefined ? (
        <button
          type="button"
          className="note-database__button"
          aria-label={t('editor.database.addRowInGroup', { group: label })}
          onClick={() => {
            props.onAddRow(
              props.group.option === null ? {} : { [groupField.key]: props.group.option.id },
            );
          }}
        >
          {t('editor.database.addRow')}
        </button>
      ) : null}
    </section>
  );
}

function DatabaseBoard(
  props: RowsViewProps & {
    readonly groups: readonly RowGroup[];
    readonly groupField: NoteDbField | undefined;
  },
) {
  const t = useT();

  return (
    <div className="note-database__board" aria-label={t('editor.database.boardLabel')} role="group">
      {props.groups.map((group) => (
        <BoardColumn
          key={group.option?.id ?? 'none'}
          group={group}
          groupField={props.groupField}
          fields={props.fields}
          editable={props.editable}
          resolveFile={props.resolveFile}
          uploadFile={props.uploadFile}
          onCommit={props.onCommit}
          onDelete={props.onDelete}
          onAddRow={props.onAddRow}
        />
      ))}
    </div>
  );
}

/* ------------------------------------------------------------------------------------------------
 * O node view
 * ---------------------------------------------------------------------------------------------- */

interface DatabaseBlockViewProps extends NodeViewProps {
  readonly live: NoteNodeLiveOptions;
}

type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';

export function DatabaseBlockView({
  node,
  editor,
  updateAttributes,
  live,
}: DatabaseBlockViewProps) {
  const translate = useT();
  const blockId = readStringAttribute(node.attrs, 'blockId') ?? '';
  const view = databaseViewOf(node);
  const title = readStringAttribute(node.attrs, 'title');
  const label = title !== null && title.length > 0 ? title : translate('editor.database.untitled');
  const groupField = readFieldKey(readStringAttribute(node.attrs, 'groupField'));
  const sortField = readFieldKey(readStringAttribute(node.attrs, 'sortField'));
  const sortDir = readSortDir(readStringAttribute(node.attrs, 'sortDir'));
  const editable = editor.isEditable;

  const [, repaint] = useReducer((count: number) => count + 1, 0);
  useEffect(() => live.subscribe(repaint), [live]);

  const liveValues = live.values();
  const api = liveValues.databaseApi ?? null;
  const resolveFile = liveValues.resolveFile;

  const [status, setStatus] = useState<LoadStatus>(api === null ? 'idle' : 'loading');
  const [fields, setFields] = useState<readonly NoteDbField[]>([]);
  const [rows, setRows] = useState<readonly NoteDbRow[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fieldsOpen, setFieldsOpen] = useState(false);
  const fieldsPanelId = useId();

  const load = useCallback(async (): Promise<void> => {
    if (api === null) return;
    try {
      const listed = await api.listFields(blockId);
      let current = sortFields(listed.items);
      if (current.length === 0 && editor.isEditable) {
        // O aceite pede o campo título desde a criação: bloco sem campo nenhum ganha "Título".
        const seeded = await api.saveFields(blockId, {
          fields: [defaultTitleField(translate('editor.database.titleField'))],
        });
        current = sortFields(seeded.items);
      }
      const page = await api.listRows(blockId);
      setFields(current);
      setRows(page.items);
      setNextCursor(page.nextCursor);
      setStatus('ready');
    } catch {
      setStatus('error');
      setError(translate('editor.database.loadError'));
    }
  }, [api, blockId, editor.isEditable, translate]);

  useEffect(() => {
    // Fora do corpo do efeito: o lint do React não aceita `setState` síncrono em efeito. A
    // primeira carga já nasce com `status = 'loading'`.
    queueMicrotask(() => {
      void load();
    });
  }, [load]);

  /** Recarrega do zero (botão do estado de erro). */
  const retry = useCallback((): void => {
    setStatus('loading');
    setError(null);
    void load();
  }, [load]);

  const saveInputs = useCallback(
    async (inputs: readonly NoteDbFieldInput[]): Promise<boolean> => {
      if (api === null) return false;
      setBusy(true);
      setError(null);
      try {
        const saved = await api.saveFields(blockId, { fields: withPositions(inputs) });
        setFields(sortFields(saved.items));
        return true;
      } catch {
        setError(translate('editor.database.saveError'));
        return false;
      } finally {
        setBusy(false);
      }
    },
    [api, blockId, translate],
  );

  const inputsOf = useCallback(
    (list: readonly NoteDbField[]): NoteDbFieldInput[] => list.map(fieldInputOf),
    [],
  );

  const addField = useCallback(
    async (fieldLabel: string, fieldType: NoteDbFieldType): Promise<boolean> => {
      const trimmed = fieldLabel.trim().slice(0, 120);
      if (trimmed.length === 0) return false;
      const input: NoteDbFieldInput = {
        key: fieldKeyFromLabel(
          trimmed,
          fields.map((field) => field.key),
        ),
        label: trimmed,
        fieldType,
        options: fieldType === 'select' ? [] : null,
      };
      return saveInputs([...inputsOf(fields), input]);
    },
    [fields, inputsOf, saveInputs],
  );

  const renameField = useCallback(
    async (field: NoteDbField, fieldLabel: string): Promise<boolean> => {
      const trimmed = fieldLabel.trim().slice(0, 120);
      if (trimmed.length === 0 || trimmed === field.label) return false;
      return saveInputs(
        fields.map((item) =>
          item.key === field.key ? { ...fieldInputOf(item), label: trimmed } : fieldInputOf(item),
        ),
      );
    },
    [fields, saveInputs],
  );

  const changeFieldType = useCallback(
    async (field: NoteDbField, fieldType: NoteDbFieldType): Promise<boolean> => {
      if (fieldType === field.fieldType) return false;
      return saveInputs(
        fields.map((item) =>
          item.key === field.key
            ? {
                ...fieldInputOf(item),
                fieldType,
                options: fieldType === 'select' ? (item.options ?? []) : null,
              }
            : fieldInputOf(item),
        ),
      );
    },
    [fields, saveInputs],
  );

  const moveField = useCallback(
    async (field: NoteDbField, offset: number): Promise<boolean> => {
      const index = fields.findIndex((item) => item.key === field.key);
      const target = index + offset;
      if (index < 0 || target < 0 || target >= fields.length) return false;
      const next = [...fields];
      const [moved] = next.splice(index, 1);
      if (moved === undefined) return false;
      next.splice(target, 0, moved);
      return saveInputs(inputsOf(next));
    },
    [fields, inputsOf, saveInputs],
  );

  const removeField = useCallback(
    async (field: NoteDbField): Promise<boolean> =>
      saveInputs(inputsOf(fields.filter((item) => item.key !== field.key))),
    [fields, inputsOf, saveInputs],
  );

  const changeOptions = useCallback(
    async (field: NoteDbField, options: readonly NoteDbSelectOption[]): Promise<boolean> =>
      saveInputs(
        fields.map((item) =>
          item.key === field.key
            ? { ...fieldInputOf(item), options: [...options] }
            : fieldInputOf(item),
        ),
      ),
    [fields, saveInputs],
  );

  const addRow = useCallback(
    (values: Readonly<Record<string, NoteDbValue>>): void => {
      if (api === null) return;
      setBusy(true);
      setError(null);
      void api
        .createRow(blockId, { values })
        .then((row) => {
          setRows((current) => [...current, row]);
        })
        .catch(() => {
          setError(translate('editor.database.rowError'));
        })
        .finally(() => {
          setBusy(false);
        });
    },
    [api, blockId, translate],
  );

  const commitCell = useCallback(
    async (row: NoteDbRow, field: NoteDbField, value: NoteDbValue): Promise<boolean> => {
      if (api === null) return false;
      try {
        const updated = await api.updateRow(blockId, row.id, { values: { [field.key]: value } });
        setRows((current) => current.map((item) => (item.id === updated.id ? updated : item)));
        return true;
      } catch {
        setError(translate('editor.database.rowError'));
        return false;
      }
    },
    [api, blockId, translate],
  );

  const deleteRow = useCallback(
    (row: NoteDbRow): void => {
      if (api === null) return;
      setBusy(true);
      setError(null);
      void api
        .deleteRow(blockId, row.id)
        .then(() => {
          setRows((current) => current.filter((item) => item.id !== row.id));
        })
        .catch(() => {
          setError(translate('editor.database.rowError'));
        })
        .finally(() => {
          setBusy(false);
        });
    },
    [api, blockId, translate],
  );

  const loadMore = useCallback((): void => {
    if (api === null || nextCursor === null) return;
    setBusy(true);
    void api
      .listRows(blockId, nextCursor)
      .then((page) => {
        setRows((current) => [...current, ...page.items]);
        setNextCursor(page.nextCursor);
      })
      .catch(() => {
        setError(translate('editor.database.loadError'));
      })
      .finally(() => {
        setBusy(false);
      });
  }, [api, blockId, nextCursor, translate]);

  const visibleRows = useMemo(
    () => sortRows(rows, fields, sortField, sortDir),
    [fields, rows, sortDir, sortField],
  );
  const boardGroups = useMemo(
    () => groupRows(visibleRows, groupField, fields),
    [fields, groupField, visibleRows],
  );
  const groupFieldDefinition = fields.find(
    (field) => field.key === groupField && field.fieldType === 'select',
  );
  const selectFields = fields.filter((field) => field.fieldType === 'select');
  const activeSortField = fields.some((field) => field.key === sortField) ? (sortField ?? '') : '';

  return (
    <NodeViewWrapper
      className="note-database"
      role="group"
      aria-label={translate('editor.database.label')}
      data-view={view}
      data-block-id={blockId}
    >
      <div className="note-database__head">
        <span className="note-database__title">{label}</span>
        <span className="note-database__view">{translate(VIEW_LABEL_KEYS[view])}</span>
      </div>

      <div
        className="note-database__toolbar"
        role="toolbar"
        aria-label={translate('editor.database.viewToolbar')}
      >
        {EDITOR_DATABASE_VIEWS.map((candidate) => (
          <button
            key={candidate}
            type="button"
            className="note-database__button note-database__view-button"
            aria-pressed={candidate === view}
            disabled={!editable}
            onClick={() => {
              if (candidate !== view) updateAttributes({ view: candidate });
            }}
          >
            {translate(VIEW_LABEL_KEYS[candidate])}
          </button>
        ))}

        {status === 'ready' && fields.length > 0 ? (
          <>
            <label className="note-database__control">
              <span className="note-database__control-label">
                {translate('editor.database.sortLabel')}
              </span>
              <select
                className="note-database__select"
                aria-label={translate('editor.database.sortLabel')}
                value={activeSortField}
                disabled={!editable}
                onChange={(event) => {
                  const next = event.currentTarget.value;
                  updateAttributes({ sortField: next.length === 0 ? null : next });
                }}
              >
                <option value="">{translate('editor.database.sortNone')}</option>
                {fields.map((field) => (
                  <option key={field.key} value={field.key}>
                    {field.label}
                  </option>
                ))}
              </select>
            </label>
            <button
              type="button"
              className="note-database__button"
              aria-label={translate('editor.database.sortDirection', {
                direction:
                  sortDir === 'asc'
                    ? translate('editor.database.sortAsc')
                    : translate('editor.database.sortDesc'),
              })}
              aria-pressed={sortDir === 'desc'}
              disabled={!editable || activeSortField === ''}
              onClick={() => {
                updateAttributes({ sortDir: sortDir === 'asc' ? 'desc' : 'asc' });
              }}
            >
              {sortDir === 'asc'
                ? translate('editor.database.sortAsc')
                : translate('editor.database.sortDesc')}
            </button>
            {view !== 'board' ? null : (
              <label className="note-database__control">
                <span className="note-database__control-label">
                  {translate('editor.database.groupLabel')}
                </span>
                <select
                  className="note-database__select"
                  aria-label={translate('editor.database.groupLabel')}
                  value={groupFieldDefinition === undefined ? '' : groupFieldDefinition.key}
                  disabled={!editable}
                  onChange={(event) => {
                    const next = event.currentTarget.value;
                    updateAttributes({ groupField: next.length === 0 ? null : next });
                  }}
                >
                  <option value="">{translate('editor.database.groupNone')}</option>
                  {selectFields.map((field) => (
                    <option key={field.key} value={field.key}>
                      {field.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
          </>
        ) : null}

        {editable && api !== null && status === 'ready' ? (
          <button
            type="button"
            className="note-database__button"
            aria-expanded={fieldsOpen}
            aria-controls={fieldsPanelId}
            onClick={() => {
              setFieldsOpen((current) => !current);
            }}
          >
            {translate('editor.database.fieldsButton')}
          </button>
        ) : null}
      </div>

      {error === null ? null : (
        <div className="note-database__error" role="alert">
          <span>{error}</span>
          <button type="button" className="note-database__button" onClick={retry}>
            {translate('editor.database.retry')}
          </button>
        </div>
      )}

      {status === 'loading' ? (
        <p className="note-database__hint" role="status">
          {translate('editor.database.loading')}
        </p>
      ) : null}

      {status === 'idle' ? (
        <p className="note-database__hint">{translate('editor.database.noData')}</p>
      ) : null}

      {status === 'ready' && fields.length === 0 ? (
        <p className="note-database__hint">{translate('editor.database.noFields')}</p>
      ) : null}

      {status === 'ready' && fields.length > 0 ? (
        <>
          {view === 'table' ? (
            <DatabaseTable
              fields={fields}
              rows={visibleRows}
              editable={editable}
              resolveFile={resolveFile}
              uploadFile={api?.uploadFile}
              onCommit={commitCell}
              onDelete={deleteRow}
              onAddRow={addRow}
            />
          ) : null}
          {view === 'list' ? (
            <DatabaseList
              fields={fields}
              rows={visibleRows}
              editable={editable}
              resolveFile={resolveFile}
              uploadFile={api?.uploadFile}
              onCommit={commitCell}
              onDelete={deleteRow}
              onAddRow={addRow}
            />
          ) : null}
          {view === 'gallery' ? (
            <DatabaseGallery
              fields={fields}
              rows={visibleRows}
              editable={editable}
              resolveFile={resolveFile}
              uploadFile={api?.uploadFile}
              onCommit={commitCell}
              onDelete={deleteRow}
              onAddRow={addRow}
            />
          ) : null}
          {view === 'board' ? (
            <>
              {groupFieldDefinition === undefined ? (
                <p className="note-database__hint">{translate('editor.database.groupHint')}</p>
              ) : null}
              <DatabaseBoard
                fields={fields}
                rows={visibleRows}
                editable={editable}
                resolveFile={resolveFile}
                uploadFile={api?.uploadFile}
                onCommit={commitCell}
                onDelete={deleteRow}
                onAddRow={addRow}
                groups={boardGroups}
                groupField={groupFieldDefinition}
              />
            </>
          ) : null}

          {visibleRows.length === 0 ? (
            <p className="note-database__hint">{translate('editor.database.empty')}</p>
          ) : null}

          {editable ? (
            <div className="note-database__actions">
              <button
                type="button"
                className="note-database__button note-database__button--primary"
                disabled={busy}
                onClick={() => {
                  addRow({});
                }}
              >
                {translate('editor.database.addRow')}
              </button>
              {nextCursor === null ? null : (
                <button
                  type="button"
                  className="note-database__button"
                  disabled={busy}
                  onClick={loadMore}
                >
                  {translate('editor.database.loadMore')}
                </button>
              )}
            </div>
          ) : null}
        </>
      ) : null}

      {status === 'ready' && editable && fieldsOpen ? (
        <DatabaseFieldPanel
          panelId={fieldsPanelId}
          fields={fields}
          busy={busy}
          onAdd={addField}
          onRename={renameField}
          onChangeType={changeFieldType}
          onMove={moveField}
          onRemove={removeField}
          onOptions={changeOptions}
        />
      ) : null}
    </NodeViewWrapper>
  );
}

function createDatabaseNodeView(options: DatabaseBlockOptions) {
  const live =
    options.liveOptions ?? createNoteNodeLiveOptions({ databaseApi: options.databaseApi });

  return function DatabaseNodeView(props: NodeViewProps) {
    return <DatabaseBlockView {...props} live={live} />;
  };
}

export const DatabaseBlock = Node.create<DatabaseBlockOptions>({
  name: 'databaseBlock',

  group: 'block',

  atom: true,

  addOptions() {
    return { HTMLAttributes: {}, databaseApi: undefined, liveOptions: undefined };
  },

  addAttributes() {
    return {
      view: {
        default: 'table',
        parseHTML: (element) => element.getAttribute('data-view'),
        renderHTML: (attributes) => {
          const view = readStringAttribute(attributes, 'view');
          return { 'data-view': isDatabaseView(view) ? view : 'table' };
        },
      },
      title: {
        default: undefined,
        parseHTML: (element) => readDatabaseTitle(element.getAttribute('data-title')),
        renderHTML: (attributes) => {
          const title = readStringAttribute(attributes, 'title');
          return title === null ? {} : { 'data-title': readDatabaseTitle(title) ?? '' };
        },
      },
      groupField: {
        default: null,
        parseHTML: (element) => readFieldKey(element.getAttribute('data-group-field')),
        renderHTML: (attributes) => {
          const field = readFieldKey(readStringAttribute(attributes, 'groupField'));
          return field === null ? {} : { 'data-group-field': field };
        },
      },
      sortField: {
        default: null,
        parseHTML: (element) => readFieldKey(element.getAttribute('data-sort-field')),
        renderHTML: (attributes) => {
          const field = readFieldKey(readStringAttribute(attributes, 'sortField'));
          return field === null ? {} : { 'data-sort-field': field };
        },
      },
      sortDir: {
        default: undefined,
        parseHTML: (element) => {
          const value = element.getAttribute('data-sort-dir');
          return value === 'asc' || value === 'desc' ? value : undefined;
        },
        renderHTML: (attributes) => {
          const sortDir = readStringAttribute(attributes, 'sortDir');
          return sortDir === 'asc' || sortDir === 'desc' ? { 'data-sort-dir': sortDir } : {};
        },
      },
    };
  },

  parseHTML() {
    return [{ tag: 'div[data-type="databaseBlock"]' }];
  },

  renderHTML({ HTMLAttributes }) {
    return [
      'div',
      mergeAttributes(this.options.HTMLAttributes, HTMLAttributes, {
        'data-type': 'databaseBlock',
        role: 'group',
        'aria-label': t('editor.database.label'),
      }),
    ];
  },

  addNodeView() {
    return ReactNodeViewRenderer(createDatabaseNodeView(this.options));
  },
});
