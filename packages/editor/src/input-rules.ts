import { EDITOR_CODE_LANGUAGES } from '@cupula/contracts';
import type { EditorCodeLanguage } from '@cupula/contracts';
import { Extension, nodeInputRule, textblockTypeInputRule, wrappingInputRule } from '@tiptap/core';
import type { InputRule } from '@tiptap/core';
import type { NodeType, Schema } from '@tiptap/pm/model';

/**
 * Markdown ao digitar (contrato da fase 1, seção 9.4/D3).
 *
 * O StarterKit já registra regras para título, listas, citação, código e divisor. Esta extensão
 * declara **de novo**, de forma explícita e testada, as regras que o contrato exige — inclusive a
 * checklist (`[] `), que depende de `taskItem` estar no schema. Quando as duas cópias casam, a
 * primeira que trata vence e o resultado é o mesmo; a diferença é que aqui a lista do contrato
 * tem teste próprio, então uma troca de opção do StarterKit não apaga o comportamento em silêncio.
 *
 * Nada aqui cria nós fora do vocabulário fechado: as regras só trocam o tipo do bloco atual ou
 * embrulham o parágrafo num nó que já existe em `EDITOR_NODES` (seção 6.1).
 */

/** Sintaxes aceitas, exportadas para o teste conferir uma a uma. */
export const MARKDOWN_PATTERNS = Object.freeze({
  heading: /^(#{1,3})\s$/,
  bulletList: /^\s*([-+*])\s$/,
  orderedList: /^(\d+)\.\s$/,
  taskItem: /^\s*\[([ xX])?\]\s$/,
  blockquote: /^\s*>\s$/,
  codeBlock: /^```([a-z]{1,32})?[\s\n]$/,
  horizontalRule: /^(?:---|___\s|\*\*\*\s)$/,
});

function isCodeLanguage(value: string): value is EditorCodeLanguage {
  return EDITOR_CODE_LANGUAGES.some((language) => language === value);
}

/** Tipo de nó do schema, ou `null` quando a extensão correspondente não está registrada. */
function nodeTypeOf(schema: Schema, name: string): NodeType | null {
  const type = schema.nodes[name];
  return type === undefined ? null : type;
}

export const NoteMarkdownInputRules = Extension.create({
  name: 'noteMarkdownInputRules',

  // Acima da prioridade padrão (100): as regras desta extensão são avaliadas antes das do kit.
  priority: 1000,

  addInputRules() {
    const schema = this.editor.schema;
    const rules: InputRule[] = [];

    const heading = nodeTypeOf(schema, 'heading');
    const bulletList = nodeTypeOf(schema, 'bulletList');
    const orderedList = nodeTypeOf(schema, 'orderedList');
    const taskItem = nodeTypeOf(schema, 'taskItem');
    const blockquote = nodeTypeOf(schema, 'blockquote');
    const codeBlock = nodeTypeOf(schema, 'codeBlock');
    const horizontalRule = nodeTypeOf(schema, 'horizontalRule');

    if (heading !== null) {
      rules.push(
        textblockTypeInputRule({
          find: MARKDOWN_PATTERNS.heading,
          type: heading,
          getAttributes: (match) => ({
            level: Math.min(3, Math.max(1, (match[1] ?? '#').length)),
          }),
        }),
      );
    }

    if (bulletList !== null) {
      rules.push(wrappingInputRule({ find: MARKDOWN_PATTERNS.bulletList, type: bulletList }));
    }

    if (orderedList !== null) {
      rules.push(
        wrappingInputRule({
          find: MARKDOWN_PATTERNS.orderedList,
          type: orderedList,
          getAttributes: (match) => {
            const start = Number.parseInt(match[1] ?? '1', 10);
            return { start: Number.isFinite(start) && start > 0 ? start : 1 };
          },
        }),
      );
    }

    if (taskItem !== null) {
      rules.push(
        wrappingInputRule({
          find: MARKDOWN_PATTERNS.taskItem,
          type: taskItem,
          getAttributes: (match) => ({ checked: (match[1] ?? '').toLowerCase() === 'x' }),
        }),
      );
    }

    if (blockquote !== null) {
      rules.push(wrappingInputRule({ find: MARKDOWN_PATTERNS.blockquote, type: blockquote }));
    }

    if (codeBlock !== null) {
      rules.push(
        textblockTypeInputRule({
          find: MARKDOWN_PATTERNS.codeBlock,
          type: codeBlock,
          getAttributes: (match) => {
            const language = match[1] ?? '';
            return { language: isCodeLanguage(language) ? language : null };
          },
        }),
      );
    }

    if (horizontalRule !== null) {
      rules.push(nodeInputRule({ find: MARKDOWN_PATTERNS.horizontalRule, type: horizontalRule }));
    }

    return rules;
  },
});
