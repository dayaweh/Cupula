/**
 * `@cupula/editor` — editor de notas da fase 1 e interface de IP2.
 *
 * ## `<NoteEditor />` (IP2, libera E3)
 *
 * O componente é controlado pela tela: o documento vem de `page_contents` e cada edição válida
 * sai por `onSave`, que a tela entrega ao autosave (seção 7.4). O editor **não** guarda cópia
 * própria do documento nem decide quando salvar.
 *
 * | Prop                 | Obrigatória | O que faz                                                                     |
 * | -------------------- | ----------- | ----------------------------------------------------------------------------- |
 * | `doc`                | sim         | Documento validado pelo contrato (`EditorDoc`), última versão do servidor.     |
 * | `revision`           | sim         | Revisão de `page_contents` a que `doc` corresponde (conflito entre abas).      |
 * | `onSave`             | sim         | Recebe cada documento que passou em `editorDocSchema`; descarte é silencioso.  |
 * | `onUpload`           | sim         | Aviso dos arquivos aceitos antes de subirem (limites de 2.10 conferidos).     |
 * | `readOnly`           | não         | Monta sem edição, sem barra e sem menu `/` (prévia, versão antiga, lixeira).   |
 * | `labelledBy`         | não         | `id` do `h1` do título da nota, para `aria-labelledby` (seção 7.5).            |
 * | `describedBy`        | não         | `id` do `SaveStatus`, para `aria-describedby` (seção 7.5).                     |
 * | `onCreateFromWikilink` | não       | Cria a nota de um `[[título]]` sem `pageId` (seção 2.5).                      |
 * | `onOpenPage`         | não         | Abre a nota de um `[[título]]` com `pageId` sem recarregar a tela.             |
 * | `resolveFile`        | não         | Metadados do anexo por `fileId` (nome/MIME/tamanho) para imagem e arquivo.    |
 * | `searchLinkTargets`  | não         | Busca de páginas do autocomplete do `[[ ]]` (seção 5.1).                     |
 * | `renderPdfPreview`   | não         | Prévia de PDF; padrão `createPdfPreview`. Devolver `null` deixa só o cartão.  |
 * | `onPickImage`        | não         | Seletor de arquivo do comando "Imagem"; sem ele o editor cria um `input`.      |
 * | `onError`            | não         | Falha ao criar/carregar a nota; a tela mostra o erro e nada é gravado.        |
 * | `databaseApi`        | não         | Campos e linhas do bloco "Banco de dados" (2.3/5.3), ligados à página.          |
 *
 * Os componentes de apoio (`EditorToolbar`, `SaveStatus`, `LinkDialog`) e as leituras de
 * `preview.ts` são exportados para E3 compor a tela sem reimplementar estado de salvamento,
 * diálogo de link ou contagem de palavras.
 */
export { NoteEditor } from './note-editor.tsx';
export type { NoteEditorProps } from './note-editor.tsx';
export type { NoteExtensionsOptions } from './extensions.ts';
export {
  BLOCK_ID_ATTRIBUTE,
  BLOCK_ID_NODE_TYPES,
  EDITOR_PENDING_NODES,
  HEADING_TAG_BY_LEVEL,
  createEmptyNoteDoc,
  createNoteExtensions,
  createNoteSchema,
  headingTagForLevel,
  isDocSupportedBySchema,
  newBlockId,
} from './extensions.ts';
export type { NoteHeadingTag } from './extensions.ts';
export {
  ALL_EDITOR_SHORTCUTS,
  LINK_SHORTCUT,
  NOTE_TOOLBAR_MENU_ID,
  TOOLBAR_BLOCK_ITEMS,
  TOOLBAR_ITEMS,
  TOOLBAR_SHORTCUTS,
  EditorToolbar,
  ariaKeyShortcuts,
  isLinkShortcut,
} from './editor-toolbar.tsx';
export type {
  EditorToolbarProps,
  ToolbarBlockDefinition,
  ToolbarBlockId,
  ToolbarItemDefinition,
  ToolbarItemId,
  ToolbarMarkId,
  ToolbarShortcut,
} from './editor-toolbar.tsx';
export { NOTE_LINK_DIALOG_ID, LinkDialog } from './link-dialog.tsx';
export type { LinkDialogProps } from './link-dialog.tsx';
export { SAVE_STATE_MESSAGE_KEYS, SaveStatus, saveStatusMessageKey } from './save-status.tsx';
export type { SaveState, SaveStatusProps } from './save-status.tsx';
export { NOTE_PREVIEW_MAX_LENGTH, countWords, excerptFromText, notePreview } from './preview.ts';
export type { NotePreview, NotePreviewOptions } from './preview.ts';
export { fileContentUrl, isPdfMime, isRasterImageMime, isSvgMime } from './nodes/file-info.ts';
export type { NoteFileInfo, NoteFileResolver } from './nodes/file-info.ts';
export { createNoteNodeLiveOptions } from './nodes/live-options.ts';
export type {
  NoteDatabaseApi,
  NoteLinkTargetSearch,
  NoteMentionTargetSearch,
  NoteNodeLiveOptions,
  NoteNodeLiveValues,
} from './nodes/live-options.ts';
export type { PdfPreviewContext, PdfPreviewRenderer } from './nodes/file-block.ts';
export { createPdfPreview, isPreviewablePdfFileId } from './nodes/pdf-preview.ts';
export {
  WIKILINK_INPUT_PATTERN,
  WIKILINK_TRIGGER,
  exactLinkTarget,
  isSafeWikilinkTarget,
  noteHref,
  resolvePendingWikilinks,
  wikilinkTitleKey,
} from './nodes/wikilink.ts';
export {
  WIKILINK_MENU_ID,
  WikilinkMenu,
  detectWikilinkTrigger,
  insertWikilink,
} from './wikilink-menu.tsx';
export type { WikilinkMenuProps, WikilinkTrigger } from './wikilink-menu.tsx';
export {
  PERSON_MENTION_MENU_ID,
  PERSON_MENTION_SEARCH_DEBOUNCE_MS,
  PERSON_MENTION_TRIGGER,
  PersonMentionMenu,
  detectPersonMentionTrigger,
  insertPersonMention,
} from './person-mention-menu.tsx';
export type { PersonMentionMenuProps, PersonMentionTrigger } from './person-mention-menu.tsx';
export {
  PersonMention,
  isSafePersonMentionName,
  personHref,
  personInitials,
} from './nodes/person-mention.ts';
export type { PersonMentionOptions } from './nodes/person-mention.ts';
export {
  BLOCK_MENU_ID,
  BlockHandle,
  TRANSFORM_TARGETS,
  blockAtPos,
  currentBlockPos,
  deleteBlock,
  duplicateBlock,
  moveBlockByOffset,
  runBlockAction,
  transformBlock,
} from './block-handle.tsx';
export type {
  BlockActionId,
  BlockHandleProps,
  BlockPosition,
  TransformTarget,
} from './block-handle.tsx';
export {
  SLASH_COMMANDS,
  SLASH_MENU_ID,
  SLASH_TRIGGER,
  SlashMenu,
  applySlashCommand,
  detectSlashTrigger,
  filterSlashCommands,
  normalizeSlashText,
} from './slash-menu.tsx';
export type {
  SlashCommandDefinition,
  SlashCommandId,
  SlashMenuProps,
  SlashTrigger,
} from './slash-menu.tsx';
export { MARKDOWN_PATTERNS, NoteMarkdownInputRules } from './input-rules.ts';
export {
  PASTE_ALLOWED_ATTRIBUTES,
  PASTE_ALLOWED_TAGS,
  SAFE_NOTE_HREF_PATTERN,
  NotePaste,
  filesFromTransfer,
  sanitizePastedHtml,
} from './paste.ts';
export type { FileTransferLike, TransferItemLike } from './paste.ts';
export {
  BLOB_CACHE_MAX_BYTES,
  BLOB_CACHE_MAX_ENTRIES,
  BlobUrlCache,
  useBlobUrlCache,
} from './media/blob-cache.ts';
export type { BlobUrlCacheOptions } from './media/blob-cache.ts';
export { fetchAttachmentBlob } from './nodes/image-block.ts';
export {
  MAX_ATTACHMENT_BYTES,
  MAX_NOTE_ATTACHMENTS,
  NOTE_FILES_ENDPOINT,
  NOTE_REQUEST_HEADER,
  attachmentBlockJson,
  checkUploadLimits,
  countAttachmentBlocks,
  insertAttachmentBlocks,
  uploadFailureMessage,
  uploadNoteFile,
} from './media/upload.ts';
export type {
  AttachmentInsertion,
  NoteUploadOptions,
  UploadFailure,
  UploadFailureReason,
  UploadFileResult,
  UploadLimitOptions,
  UploadLimitResult,
} from './media/upload.ts';
export {
  BLOCK_MENU_SHORTCUT,
  EDITOR_SHORTCUTS,
  SLASH_MENU_CHARACTER,
  isBlockMenuShortcut,
} from './shortcuts.ts';
export type { EditorShortcut, ShortcutEventLike } from './shortcuts.ts';
