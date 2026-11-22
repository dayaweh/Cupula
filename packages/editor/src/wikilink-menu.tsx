import { LINK_TARGET_QUERY_MAX } from '@cupula/contracts';
import type { PageLinkTarget } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useCallback, useEffect, useRef, useState } from 'react';

import type { NoteLinkTargetSearch } from './nodes/live-options.ts';
import { WIKILINK_TRIGGER, exactLinkTarget, isSafeWikilinkTarget } from './nodes/wikilink.ts';

export const WIKILINK_MENU_ID = 'note-wikilink-menu';

export const WIKILINK_SEARCH_DEBOUNCE_MS = 120;

export interface WikilinkTrigger {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

export function detectWikilinkTrigger(editor: Editor): WikilinkTrigger | null {
  if (!editor.isEditable) return null;

  const { selection } = editor.state;
  if (!selection.empty) return null;

  const $from = selection.$from;
  if ($from.parent.type.spec.code === true) return null;

  const text = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');
  const start = text.lastIndexOf(WIKILINK_TRIGGER);
  if (start < 0) return null;

  const query = text.slice(start + WIKILINK_TRIGGER.length);
  if (query.includes('\n') || query.includes('[') || query.includes(']')) return null;
  if (query.length > 300) return null;

  return {
    from: $from.start() + start,
    to: selection.from,
    query,
  };
}

export function insertWikilink(
  editor: Editor,
  trigger: WikilinkTrigger,
  attrs: { readonly target: string; readonly pageId: string | null },
): boolean {
  const target = attrs.target.trim();
  if (!isSafeWikilinkTarget(target)) return false;

  const type = editor.schema.nodes['wikilink'];
  if (type === undefined) return false;

  const node = type.create({ target, pageId: attrs.pageId });
  const { state } = editor;

  try {
    const tr = state.tr.replaceWith(trigger.from, trigger.to, node);
    tr.setSelection(TextSelection.create(tr.doc, trigger.from + node.nodeSize));
    tr.scrollIntoView();
    editor.view.dispatch(tr);
    editor.commands.focus();
    return true;
  } catch {
    return false;
  }
}

interface WikilinkOffer {
  readonly id: string;
  readonly kind: 'target' | 'create';
  readonly title: string;
  readonly pageId: string | null;
  readonly icon: string | null;
}

export interface WikilinkMenuProps {
  readonly editor: Editor;
  readonly trigger: WikilinkTrigger;
  readonly searchLinkTargets: NoteLinkTargetSearch;
  readonly onDismiss: () => void;
}

function optionId(offer: WikilinkOffer): string {
  return `note-wikilink-option-${offer.kind}-${offer.id}`;
}

export function WikilinkMenu({ editor, trigger, searchLinkTargets, onDismiss }: WikilinkMenuProps) {
  const translate = useT();
  const term = trigger.query.trim();
  const [settled, setSettled] = useState<{
    readonly term: string;
    readonly items: readonly PageLinkTarget[];
  } | null>(null);
  const [activeState, setActiveState] = useState<{
    readonly query: string;
    readonly index: number;
  }>({ query: trigger.query, index: 0 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const request = useRef(0);

  useEffect(() => {
    request.current += 1;
    const id = request.current;

    if (term.length === 0 || term.length > LINK_TARGET_QUERY_MAX) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchLinkTargets(term, controller.signal)
        .then((targets) => {
          if (request.current !== id) return;
          setSettled({ term, items: targets });
        })
        .catch(() => {
          if (request.current !== id) return;
          setSettled({ term, items: [] });
        });
    }, WIKILINK_SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchLinkTargets, term]);

  const items = settled !== null && settled.term === term ? settled.items : [];
  const loading = term.length > 0 && term.length <= LINK_TARGET_QUERY_MAX && settled?.term !== term;

  const exact = exactLinkTarget(items, term);
  const showCreate = term.length > 0 && isSafeWikilinkTarget(term) && exact === null;

  const offers: readonly WikilinkOffer[] = [
    ...items.map((item) => ({
      id: item.id,
      kind: 'target' as const,
      title: item.title,
      pageId: item.id,
      icon: item.icon,
    })),
    ...(showCreate
      ? [
          {
            id: 'create',
            kind: 'create' as const,
            title: term,
            pageId: null,
            icon: null,
          },
        ]
      : []),
  ];

  if (activeState.query !== trigger.query) {
    setActiveState({ query: trigger.query, index: 0 });
  }

  const safeIndex = offers.length === 0 ? 0 : Math.min(activeState.index, offers.length - 1);
  const active = offers[safeIndex] ?? null;

  const choose = useCallback(
    (offer: WikilinkOffer): void => {
      const current = detectWikilinkTrigger(editor) ?? trigger;
      if (insertWikilink(editor, current, { target: offer.title, pageId: offer.pageId })) {
        onDismiss();
      }
    },
    [editor, onDismiss, trigger],
  );

  useEffect(() => {
    const box = boxRef.current;
    if (box === null) return;

    const { view } = editor;
    try {
      const coords = view.coordsAtPos(trigger.from);
      const rect = view.dom.getBoundingClientRect();
      box.style.setProperty('--note-menu-left', `${Math.max(0, coords.left - rect.left)}px`);
      box.style.setProperty('--note-menu-top', `${Math.max(0, coords.bottom - rect.top + 4)}px`);
    } catch {}
  }, [editor, trigger.from]);

  useEffect(() => {
    const surface = editor.view.dom;
    surface.setAttribute('aria-controls', WIKILINK_MENU_ID);
    surface.setAttribute('aria-haspopup', 'listbox');

    if (active === null) {
      surface.removeAttribute('aria-activedescendant');
    } else {
      surface.setAttribute('aria-activedescendant', optionId(active));
    }

    return () => {
      surface.removeAttribute('aria-controls');
      surface.removeAttribute('aria-haspopup');
      surface.removeAttribute('aria-activedescendant');
    };
  }, [editor, active]);

  useEffect(() => {
    const surface = editor.view.dom;

    const onKeyDown = (event: KeyboardEvent): void => {
      if (event.isComposing) return;

      if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
        event.preventDefault();
        event.stopPropagation();
        if (offers.length === 0) return;

        const step = event.key === 'ArrowDown' ? 1 : -1;
        setActiveState((current) => ({
          query: current.query,
          index:
            (Math.min(current.index, offers.length - 1) + step + offers.length) % offers.length,
        }));
        return;
      }

      if (event.key === 'Enter' || event.key === 'Tab') {
        if (active === null) return;
        event.preventDefault();
        event.stopPropagation();
        choose(active);
        return;
      }

      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        onDismiss();
      }
    };

    surface.addEventListener('keydown', onKeyDown, true);
    return () => {
      surface.removeEventListener('keydown', onKeyDown, true);
    };
  }, [active, choose, editor, offers.length, onDismiss]);

  const status =
    active === null
      ? translate('editor.wikilink.suggestionsEmpty')
      : translate('editor.wikilink.suggestionsAnnounce', { count: offers.length });

  const emptyMessage =
    term.length === 0
      ? translate('editor.wikilink.typeToSearch')
      : loading
        ? translate('editor.wikilink.suggestionsLoading')
        : translate('editor.wikilink.suggestionsEmpty');

  return (
    <div className="note-slash note-wikilink-menu" ref={boxRef}>
      <p className="note-editor__sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <div
        id={WIKILINK_MENU_ID}
        className="note-slash__list"
        role="listbox"
        aria-label={translate('editor.wikilink.suggestionsLabel')}
      >
        {offers.length === 0 ? (
          <p className="note-slash__empty">{emptyMessage}</p>
        ) : (
          offers.map((offer, index) => (
            <div
              key={optionId(offer)}
              id={optionId(offer)}
              role="option"
              aria-selected={index === safeIndex}
              className="note-slash__option"
              data-active={index === safeIndex}
              onMouseDown={(event) => {
                event.preventDefault();
              }}
              onMouseEnter={() => {
                setActiveState({ query: trigger.query, index });
              }}
              onClick={() => {
                choose(offer);
              }}
            >
              <span className="note-slash__label">
                {offer.kind === 'create' ? (
                  translate('editor.wikilink.createOption', { title: offer.title })
                ) : (
                  <>
                    {offer.icon === null ? null : <span aria-hidden="true">{offer.icon} </span>}
                    <bdi>{offer.title}</bdi>
                  </>
                )}
              </span>
              {offer.kind === 'create' ? (
                <span className="note-slash__description">
                  {translate('editor.wikilink.createOptionHint')}
                </span>
              ) : null}
            </div>
          ))
        )}
      </div>
      <p className="note-slash__hint">{translate('editor.wikilink.suggestionsHint')}</p>
    </div>
  );
}
