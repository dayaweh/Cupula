import {
  docToPlainText,
  EDITOR_CODE_LANGUAGES,
  editorDocSchema,
  MCP_LIMITS,
  NOTE_LIMITS,
  safeHref,
} from '@cupula/contracts';
import type {
  BlockquoteNode,
  BulletListNode,
  CodeBlockNode,
  EditorBlock,
  EditorCodeLanguage,
  EditorDoc,
  EditorInlineNode,
  EditorMark,
  HeadingNode,
  ListItemNode,
  OrderedListNode,
  ParagraphNode,
  TableCellNode,
  TableHeaderNode,
  TableNode,
  TaskItemNode,
  TaskListNode,
  TextNode,
} from '@cupula/contracts';
import { ValidationError } from '../errors.ts';

export interface DocToMarkdownOptions {
  readonly maxChars?: number | undefined;
}

export interface DocToMarkdownResult {
  readonly markdown: string;
  readonly truncated: boolean;
}

const BLOCK_ID_PREFIX = '00000000-0000-4000-8000-';
const LANGUAGE_NAMES: ReadonlySet<string> = new Set(EDITOR_CODE_LANGUAGES);

function blockIdSource(): () => string {
  let counter = 0;
  return () => {
    counter += 1;
    return `${BLOCK_ID_PREFIX}${counter.toString(16).padStart(12, '0')}`;
  };
}

function codeSpan(value: string): string {
  const text = value.replace(/\r\n|\r|\n/g, ' ');
  const runs = text.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  const fence = '`'.repeat(longest + 1);
  const pad = text.startsWith('`') || text.endsWith('`') ? ' ' : '';
  return `${fence}${pad}${text}${pad}${fence}`;
}

function codeFence(content: string): string {
  const runs = content.match(/`+/g) ?? [];
  const longest = runs.reduce((max, run) => Math.max(max, run.length), 0);
  return '`'.repeat(Math.max(3, longest + 1));
}

function renderTextNode(node: TextNode): string {
  const marks = node.marks ?? [];
  const has = (type: EditorMark['type']): boolean => marks.some((mark) => mark.type === type);
  let value = has('code') ? codeSpan(node.text) : node.text;
  if (has('bold')) value = `**${value}**`;
  if (has('italic')) value = `*${value}*`;
  const link = marks.find((mark) => mark.type === 'link');
  if (link !== undefined && safeHref(link.attrs.href)) {
    value = `[${value}](${link.attrs.href})`;
  }
  return value;
}

function renderInline(content: readonly EditorInlineNode[] | undefined): string {
  if (content === undefined) return '';
  return content
    .map((node) => {
      switch (node.type) {
        case 'text':
          return renderTextNode(node);
        case 'hardBreak':
          return '\n';
        case 'personMention':
          return node.attrs.name;
        case 'dreamMention':
          return node.attrs.title;
        case 'wikilink':
          return node.attrs.target;
      }
    })
    .join('');
}

function plainTextOf(node: EditorBlock): string {
  return docToPlainText({ type: 'doc', attrs: { version: 1 }, content: [node] });
}

function quoteLines(value: string, indent: string): string {
  return value
    .split('\n')
    .map((line) => (line.length > 0 ? `${indent}> ${line}` : `${indent}>`))
    .join('\n');
}

function renderList(node: BulletListNode | OrderedListNode | TaskListNode, indent: string): string {
  const ordered = node.type === 'orderedList';
  const start = node.type === 'orderedList' ? (node.attrs.start ?? 1) : 1;
  const task = node.type === 'taskList';
  const lines: string[] = [];

  node.content.forEach((item, index) => {
    const marker = ordered ? `${start + index}.` : '-';
    const checkbox = task && item.type === 'taskItem' ? (item.attrs.checked ? ' [x]' : ' [ ]') : '';
    const first = item.content[0];
    const firstText =
      first !== undefined && first.type === 'paragraph' ? renderInline(first.content) : '';
    lines.push(`${indent}${marker}${checkbox} ${firstText}`.trimEnd());

    const childIndent = `${indent}${' '.repeat(marker.length + checkbox.length + 1)}`;
    const rest = item.content.slice(1);
    const extras = first !== undefined && first.type !== 'paragraph' ? [first, ...rest] : rest;
    for (const child of extras) {
      const rendered = renderBlock(child, childIndent);
      if (rendered.length > 0) lines.push(rendered);
    }
  });

  return lines.join('\n');
}

function cellText(cell: TableCellNode | TableHeaderNode): string {
  return docToPlainText({ type: 'doc', attrs: { version: 1 }, content: cell.content })
    .replace(/\n+/g, ' ')
    .trim();
}

function renderTable(node: TableNode, indent: string): string {
  return node.content
    .map((row) => `${indent}${row.content.map((cell) => cellText(cell)).join(' | ')}`)
    .join('\n');
}

function renderBlock(node: EditorBlock, indent: string): string {
  switch (node.type) {
    case 'paragraph':
      return `${indent}${renderInline(node.content)}`;
    case 'heading':
      return `${indent}${'#'.repeat(node.attrs.level)} ${renderInline(node.content)}`.trimEnd();
    case 'bulletList':
    case 'orderedList':
    case 'taskList':
      return renderList(node, indent);
    case 'blockquote':
      return quoteLines(joinBlocks(node.content), indent);
    case 'codeBlock': {
      const content = (node.content ?? []).map((text) => text.text).join('');
      const fence = codeFence(content);
      const language = node.attrs.language ?? '';
      const body = content.length === 0 ? [] : content.split('\n');
      return [indent + fence + language, ...body.map((line) => indent + line), indent + fence].join(
        '\n',
      );
    }
    case 'horizontalRule':
      return `${indent}---`;
    case 'table':
      return renderTable(node, indent);
    case 'imageBlock':
    case 'fileBlock':
      return '';
    case 'listItem':
    case 'taskItem':
    case 'callout':
    case 'details':
    case 'detailsSummary':
    case 'detailsContent':
    case 'columns':
    case 'column':
    case 'tableRow':
    case 'tableCell':
    case 'tableHeader':
    case 'databaseBlock':
      return `${indent}${plainTextOf(node)}`;
    default: {
      const exhaustive: never = node;
      return exhaustive;
    }
  }
}

function joinBlocks(blocks: readonly EditorBlock[]): string {
  return blocks
    .map((block) => renderBlock(block, ''))
    .filter((text) => text.length > 0)
    .join('\n\n');
}

function truncate(markdown: string, maxChars: number): DocToMarkdownResult {
  const limit = Math.max(0, Math.floor(maxChars));
  if (markdown.length <= limit) return { markdown, truncated: false };

  let cut = limit;
  if (cut > 0) {
    const code = markdown.charCodeAt(cut - 1);
    if (code >= 0xd800 && code <= 0xdbff) cut -= 1;
  }
  return { markdown: markdown.slice(0, cut), truncated: true };
}

export function docToMarkdown(
  doc: EditorDoc,
  options: DocToMarkdownOptions = {},
): DocToMarkdownResult {
  return truncate(joinBlocks(doc.content), options.maxChars ?? MCP_LIMITS.maxNoteChars);
}

function addMark(marks: readonly EditorMark[], mark: EditorMark): EditorMark[] {
  if (marks.some((existing) => existing.type === mark.type)) return [...marks];
  return [...marks, mark];
}

function parseInline(value: string, marks: readonly EditorMark[] = []): EditorInlineNode[] {
  const nodes: EditorInlineNode[] = [];
  let buffer = '';

  const flush = (): void => {
    if (buffer.length === 0) return;
    nodes.push(
      marks.length > 0
        ? { type: 'text', text: buffer, marks: [...marks] }
        : { type: 'text', text: buffer },
    );
    buffer = '';
  };

  const pushText = (text: string, applied: readonly EditorMark[]): void => {
    if (text.length === 0) return;
    nodes.push(
      applied.length > 0 ? { type: 'text', text, marks: [...applied] } : { type: 'text', text },
    );
  };

  let i = 0;
  while (i < value.length) {
    const char = value.charAt(i);

    if (char === '\\' && i + 1 < value.length) {
      buffer += value.charAt(i + 1);
      i += 2;
      continue;
    }

    if (char === '`') {
      let run = 1;
      while (value.charAt(i + run) === '`') run += 1;
      const fence = '`'.repeat(run);
      const close = value.indexOf(fence, i + run);
      if (close !== -1) {
        const inner = value.slice(i + run, close);
        if (inner.length > 0) {
          flush();
          pushText(inner, addMark(marks, { type: 'code' }));
          i = close + run;
          continue;
        }
      }
      buffer += fence;
      i += run;
      continue;
    }

    if (value.startsWith('***', i)) {
      const close = value.indexOf('***', i + 3);
      if (close !== -1) {
        flush();
        const applied = addMark(addMark(marks, { type: 'bold' }), { type: 'italic' });
        nodes.push(...parseInline(value.slice(i + 3, close), applied));
        i = close + 3;
        continue;
      }
    }

    if (char === '*' && value.charAt(i + 1) === '*') {
      const close = value.indexOf('**', i + 2);
      if (close !== -1) {
        flush();
        nodes.push(...parseInline(value.slice(i + 2, close), addMark(marks, { type: 'bold' })));
        i = close + 2;
        continue;
      }
      buffer += '**';
      i += 2;
      continue;
    }

    if (char === '*') {
      const close = value.indexOf('*', i + 1);
      if (close !== -1) {
        flush();
        nodes.push(...parseInline(value.slice(i + 1, close), addMark(marks, { type: 'italic' })));
        i = close + 1;
        continue;
      }
      buffer += '*';
      i += 1;
      continue;
    }

    if (char === '[') {
      const labelEnd = value.indexOf('](', i + 1);
      if (labelEnd !== -1) {
        const hrefEnd = value.indexOf(')', labelEnd + 2);
        if (hrefEnd !== -1) {
          const label = value.slice(i + 1, labelEnd);
          const href = value.slice(labelEnd + 2, hrefEnd).trim();
          flush();
          const applied = safeHref(href)
            ? addMark(marks, { type: 'link', attrs: { href } })
            : marks;
          nodes.push(...parseInline(label, applied));
          i = hrefEnd + 1;
          continue;
        }
      }
      buffer += '[';
      i += 1;
      continue;
    }

    buffer += char;
    i += 1;
  }

  flush();
  return nodes;
}

interface ListMarker {
  readonly kind: 'bullet' | 'ordered' | 'task';
  readonly indent: number;
  readonly start?: number | undefined;
  readonly checked?: boolean | undefined;
  readonly text: string;
}

function readListMarker(line: string): ListMarker | null {
  const task = /^([ \t]*)[-*+][ \t]+\[([ xX])\][ \t]?(.*)$/.exec(line);
  if (task !== null) {
    return {
      kind: 'task',
      indent: (task[1] ?? '').length,
      checked: (task[2] ?? '').toLowerCase() === 'x',
      text: task[3] ?? '',
    };
  }

  const ordered = /^([ \t]*)(\d{1,3})[.)][ \t]+(.*)$/.exec(line);
  if (ordered !== null) {
    const start = Number(ordered[2] ?? '1');
    return {
      kind: 'ordered',
      indent: (ordered[1] ?? '').length,
      start: start >= 1 ? start : 1,
      text: ordered[3] ?? '',
    };
  }

  const bullet = /^([ \t]*)[-*+][ \t]+(.*)$/.exec(line);
  if (bullet !== null) {
    return { kind: 'bullet', indent: (bullet[1] ?? '').length, text: bullet[2] ?? '' };
  }

  return null;
}

function leadingIndent(line: string): number {
  const match = /^[ \t]*/.exec(line);
  return match?.[0].length ?? 0;
}

function isHorizontalRule(line: string): boolean {
  const trimmed = line.trim();
  return (
    /^(?:\*[ \t]*){3,}$/.test(trimmed) ||
    /^(?:-[ \t]*){3,}$/.test(trimmed) ||
    /^(?:_[ \t]*){3,}$/.test(trimmed)
  );
}

interface HeadingMatch {
  readonly level: 1 | 2 | 3;
  readonly text: string;
}

function readHeading(line: string): HeadingMatch | null {
  const match = /^ {0,3}(#{1,3})(?:[ \t]+(.*))?$/.exec(line);
  if (match === null) return null;
  const hashes = match[1] ?? '';
  const level = hashes.length === 1 ? 1 : hashes.length === 2 ? 2 : 3;
  return { level, text: match[2] ?? '' };
}

function isQuoteLine(line: string): boolean {
  return /^ {0,3}>/.test(line);
}

interface FenceStart {
  readonly fence: string;
  readonly info: string;
}

function readFenceStart(line: string): FenceStart | null {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (match === null) return null;
  const fence = match[1] ?? '';
  const info = (match[2] ?? '').trim();
  if (fence.startsWith('`') && info.includes('`')) return null;
  return { fence, info };
}

function isFenceEnd(line: string, fence: string): boolean {
  const match = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(line);
  if (match === null) return false;
  const run = match[1] ?? '';
  return run.charAt(0) === fence.charAt(0) && run.length >= fence.length;
}

function isBlockStart(line: string): boolean {
  return (
    readFenceStart(line) !== null ||
    isHorizontalRule(line) ||
    readHeading(line) !== null ||
    isQuoteLine(line) ||
    readListMarker(line) !== null
  );
}

function makeParagraph(content: readonly EditorInlineNode[], nextId: () => string): ParagraphNode {
  const attrs = { blockId: nextId() };
  return content.length > 0 ? { type: 'paragraph', attrs, content } : { type: 'paragraph', attrs };
}

function makeHeading(level: 1 | 2 | 3, value: string, nextId: () => string): HeadingNode {
  return {
    type: 'heading',
    attrs: { blockId: nextId(), level },
    content: parseInline(value),
  };
}

function parseCodeBlock(
  lines: readonly string[],
  start: number,
  fence: FenceStart,
  blocks: EditorBlock[],
  nextId: () => string,
): number {
  const body: string[] = [];
  let i = start + 1;
  while (i < lines.length && !isFenceEnd(lines[i] ?? '', fence.fence)) {
    body.push(lines[i] ?? '');
    i += 1;
  }
  if (i < lines.length) i += 1;

  const content = body.join('\n');
  const info = fence.info.split(/\s+/)[0] ?? '';
  const language: EditorCodeLanguage | null = LANGUAGE_NAMES.has(info)
    ? (info as EditorCodeLanguage)
    : null;
  const node: CodeBlockNode =
    content.length > 0
      ? {
          type: 'codeBlock',
          attrs: { blockId: nextId(), language },
          content: [{ type: 'text', text: content }],
        }
      : { type: 'codeBlock', attrs: { blockId: nextId(), language } };
  blocks.push(node);
  return i;
}

function parseBlockquote(
  lines: readonly string[],
  start: number,
  blocks: EditorBlock[],
  nextId: () => string,
  depth: number,
): number {
  const inner: string[] = [];
  let i = start;
  while (i < lines.length) {
    const match = /^ {0,3}>[ \t]?(.*)$/.exec(lines[i] ?? '');
    if (match === null) break;
    inner.push(match[1] ?? '');
    i += 1;
  }

  const content = parseBlocks(inner, nextId, depth + 1);
  const node: BlockquoteNode = {
    type: 'blockquote',
    attrs: { blockId: nextId() },
    content: content.length > 0 ? content : [makeParagraph([], nextId)],
  };
  blocks.push(node);
  return i;
}

function parseParagraph(
  lines: readonly string[],
  start: number,
  blocks: EditorBlock[],
  nextId: () => string,
): number {
  const content: EditorInlineNode[] = [];
  let i = start;
  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim().length === 0 || isBlockStart(line)) break;
    if (content.length > 0) content.push({ type: 'hardBreak' });
    content.push(...parseInline(line));
    i += 1;
  }
  blocks.push(makeParagraph(content, nextId));
  return i;
}

function parseList(
  lines: readonly string[],
  start: number,
  indent: number,
  kind: ListMarker['kind'],
  blocks: EditorBlock[],
  nextId: () => string,
  depth: number,
): number {
  assertDepth(depth);
  const items: EditorBlock[] = [];
  let firstOrderedStart = 1;
  let i = start;
  let index = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim().length === 0) {
      let next = i + 1;
      while (next < lines.length && (lines[next] ?? '').trim().length === 0) next += 1;
      const ahead = next < lines.length ? readListMarker(lines[next] ?? '') : null;
      if (ahead !== null && ahead.indent >= indent && ahead.kind === kind) {
        i = next;
        continue;
      }
      break;
    }

    const marker = readListMarker(line);
    if (marker === null || marker.indent !== indent || marker.kind !== kind) break;
    if (index === 0 && kind === 'ordered') firstOrderedStart = marker.start ?? 1;

    let itemText = marker.text;
    const extras: EditorBlock[] = [];
    i += 1;

    while (i < lines.length) {
      const nextLine = lines[i] ?? '';
      if (nextLine.trim().length === 0) break;
      const childMarker = readListMarker(nextLine);
      if (childMarker !== null && childMarker.indent > indent) {
        const childBlocks: EditorBlock[] = [];
        i = parseList(
          lines,
          i,
          childMarker.indent,
          childMarker.kind,
          childBlocks,
          nextId,
          depth + 1,
        );
        extras.push(...childBlocks);
        continue;
      }
      if (childMarker === null && leadingIndent(nextLine) > indent && !isBlockStart(nextLine)) {
        itemText = `${itemText} ${nextLine.trim()}`.trim();
        i += 1;
        continue;
      }
      break;
    }

    const content: EditorBlock[] = [makeParagraph(parseInline(itemText), nextId), ...extras];

    if (kind === 'task') {
      const item: TaskItemNode = {
        type: 'taskItem',
        attrs: { checked: marker.checked === true },
        content,
      };
      items.push(item);
    } else {
      const item: ListItemNode = { type: 'listItem', content };
      items.push(item);
    }
    index += 1;
  }

  if (items.length === 0) return start;

  if (kind === 'task') {
    const node: TaskListNode = {
      type: 'taskList',
      attrs: { blockId: nextId() },
      content: items as readonly TaskItemNode[],
    };
    blocks.push(node);
  } else if (kind === 'ordered') {
    const node: OrderedListNode = {
      type: 'orderedList',
      attrs: { blockId: nextId(), start: firstOrderedStart },
      content: items as readonly ListItemNode[],
    };
    blocks.push(node);
  } else {
    const node: BulletListNode = {
      type: 'bulletList',
      attrs: { blockId: nextId() },
      content: items as readonly ListItemNode[],
    };
    blocks.push(node);
  }

  return i;
}

function assertDepth(depth: number): void {
  if (depth > NOTE_LIMITS.depth) {
    throw new ValidationError('O texto tem níveis de citação ou de lista demais.');
  }
}

function parseBlocks(lines: readonly string[], nextId: () => string, depth = 0): EditorBlock[] {
  assertDepth(depth);
  const blocks: EditorBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    if (line.trim().length === 0) {
      i += 1;
      continue;
    }

    const fence = readFenceStart(line);
    if (fence !== null) {
      i = parseCodeBlock(lines, i, fence, blocks, nextId);
      continue;
    }

    if (isHorizontalRule(line)) {
      blocks.push({ type: 'horizontalRule', attrs: { blockId: nextId() } });
      i += 1;
      continue;
    }

    const heading = readHeading(line);
    if (heading !== null) {
      blocks.push(makeHeading(heading.level, heading.text, nextId));
      i += 1;
      continue;
    }

    if (isQuoteLine(line)) {
      i = parseBlockquote(lines, i, blocks, nextId, depth);
      continue;
    }

    const marker = readListMarker(line);
    if (marker !== null) {
      i = parseList(lines, i, marker.indent, marker.kind, blocks, nextId, depth);
      continue;
    }

    i = parseParagraph(lines, i, blocks, nextId);
  }

  return blocks;
}

function utf8Bytes(value: string): number {
  return new TextEncoder().encode(value).byteLength;
}

export function markdownToDoc(markdown: string): EditorDoc {
  if (utf8Bytes(markdown) > MCP_LIMITS.maxWriteBytes) {
    throw new ValidationError(`O texto passa de ${MCP_LIMITS.maxWriteBytes} bytes.`);
  }

  const nextId = blockIdSource();
  const lines = markdown.replace(/\r\n?/g, '\n').split('\n');
  const content = parseBlocks(lines, nextId);
  const doc: EditorDoc = {
    type: 'doc',
    attrs: { version: 1 },
    content: content.length > 0 ? content : [makeParagraph([], nextId)],
  };

  const parsed = editorDocSchema.safeParse(doc);
  if (!parsed.success) {
    throw new ValidationError(
      parsed.error.issues[0]?.message ?? 'O texto não formou um documento válido.',
    );
  }
  return parsed.data;
}
