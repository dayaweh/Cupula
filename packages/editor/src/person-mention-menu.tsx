import { LIMITS } from '@cupula/contracts';
import type { PersonMentionTarget } from '@cupula/contracts';
import { useT } from '@cupula/i18n/react';
import type { Editor } from '@tiptap/core';
import { TextSelection } from '@tiptap/pm/state';
import { useCallback, useEffect, useRef, useState } from 'react';

import { fileContentUrl } from './nodes/file-info.ts';
import { isSafeDreamMentionTitle } from './nodes/dream-mention.ts';
import type {
  NoteDreamMentionTarget,
  NoteDreamMentionTargetSearch,
  NoteMentionTargetSearch,
} from './nodes/live-options.ts';
import { isSafePersonMentionName, personInitials } from './nodes/person-mention.ts';

export const PERSON_MENTION_MENU_ID = 'note-person-mention-menu';

export const PERSON_MENTION_SEARCH_DEBOUNCE_MS = 120;

export const PERSON_MENTION_TRIGGER = '@';

const MENTION_QUERY_FORBIDDEN = /[@\n\r\t,;:!?()[\]{}<>/\\|]/u;

const OPENING_BEFORE = /[\s([{"'“‘«—–]/u;

export interface PersonMentionTrigger {
  readonly from: number;
  readonly to: number;
  readonly query: string;
}

export function detectPersonMentionTrigger(editor: Editor): PersonMentionTrigger | null {
  if (!editor.isEditable) return null;

  const { selection } = editor.state;
  if (!selection.empty) return null;

  const $from = selection.$from;
  if ($from.parent.type.spec.code === true) return null;

  const text = $from.parent.textBetween(0, $from.parentOffset, '\n', '\n');
  const start = text.lastIndexOf(PERSON_MENTION_TRIGGER);
  if (start < 0) return null;
  if (start > 0) {
    const before = text.slice(start - 1, start);
    if (!OPENING_BEFORE.test(before)) return null;
  }

  const query = text.slice(start + PERSON_MENTION_TRIGGER.length);
  if (MENTION_QUERY_FORBIDDEN.test(query)) return null;
  if (query.length > LIMITS.peopleName) return null;

  return {
    from: $from.start() + start,
    to: selection.from,
    query,
  };
}

export function insertPersonMention(
  editor: Editor,
  trigger: PersonMentionTrigger,
  attrs: { readonly personId: string; readonly name: string },
): boolean {
  const name = attrs.name.trim();
  if (!isSafePersonMentionName(name)) return false;
  if (attrs.personId.length === 0) return false;

  const type = editor.schema.nodes['personMention'];
  if (type === undefined) return false;

  const node = type.create({ personId: attrs.personId, name });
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

export function insertDreamMention(
  editor: Editor,
  trigger: PersonMentionTrigger,
  attrs: { readonly dreamId: string; readonly title: string },
): boolean {
  const title = attrs.title.trim();
  if (!isSafeDreamMentionTitle(title)) return false;
  if (attrs.dreamId.length === 0) return false;

  const type = editor.schema.nodes['dreamMention'];
  if (type === undefined) return false;

  const node = type.create({ dreamId: attrs.dreamId, title });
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

interface PersonMentionOffer {
  readonly id: string;
  readonly kind: 'target' | 'create' | 'dream';
  readonly group: 'people' | 'dreams';
  readonly name: string;
  readonly nickname: string | null;
  readonly personId: string | null;
  readonly photoFileId: string | null;
  readonly thumbFileId: string | null;
}

function targetOffer(target: PersonMentionTarget): PersonMentionOffer {
  return {
    id: target.id,
    kind: 'target',
    group: 'people',
    name: target.name,
    nickname: target.nickname,
    personId: target.id,
    photoFileId: target.photoFileId,
    thumbFileId: null,
  };
}

function createOffer(name: string): PersonMentionOffer {
  return {
    id: 'create',
    kind: 'create',
    group: 'people',
    name,
    nickname: null,
    personId: null,
    photoFileId: null,
    thumbFileId: null,
  };
}

function dreamOffer(target: NoteDreamMentionTarget): PersonMentionOffer {
  return {
    id: target.id,
    kind: 'dream',
    group: 'dreams',
    name: target.title,
    nickname: null,
    personId: null,
    photoFileId: null,
    thumbFileId: target.thumbFileId,
  };
}

function optionId(offer: PersonMentionOffer): string {
  return `note-person-mention-option-${offer.kind}-${offer.id}`;
}

function sameName(offer: PersonMentionOffer, term: string): boolean {
  const key = term.trim().toLocaleLowerCase('pt-BR');
  if (key.length === 0) return false;
  return (
    offer.name.trim().toLocaleLowerCase('pt-BR') === key ||
    (offer.nickname ?? '').trim().toLocaleLowerCase('pt-BR') === key
  );
}

export interface PersonMentionMenuProps {
  readonly editor: Editor;
  readonly trigger: PersonMentionTrigger;
  readonly searchMentionTargets?: NoteMentionTargetSearch | undefined;
  readonly searchDreamMentionTargets?: NoteDreamMentionTargetSearch | undefined;
  readonly onDismiss: () => void;
  readonly onCreatePerson?:
    ((name: string, onCreated: (person: PersonMentionTarget) => void) => void) | undefined;
}

export function PersonMentionMenu({
  editor,
  trigger,
  searchMentionTargets,
  searchDreamMentionTargets,
  onDismiss,
  onCreatePerson,
}: PersonMentionMenuProps) {
  const translate = useT();
  const term = trigger.query.trim();
  const [settled, setSettled] = useState<{
    readonly term: string;
    readonly items: readonly PersonMentionTarget[];
  } | null>(null);
  const [settledDreams, setSettledDreams] = useState<{
    readonly term: string;
    readonly items: readonly NoteDreamMentionTarget[];
  } | null>(null);
  const [activeState, setActiveState] = useState<{
    readonly query: string;
    readonly index: number;
  }>({ query: trigger.query, index: 0 });
  const boxRef = useRef<HTMLDivElement | null>(null);
  const request = useRef(0);
  const dreamRequest = useRef(0);

  useEffect(() => {
    request.current += 1;
    const id = request.current;

    if (term.length === 0 || searchMentionTargets === undefined) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchMentionTargets(term, controller.signal)
        .then((targets) => {
          if (request.current !== id) return;
          setSettled({ term, items: targets });
        })
        .catch(() => {
          if (request.current !== id) return;
          setSettled({ term, items: [] });
        });
    }, PERSON_MENTION_SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchMentionTargets, term]);

  useEffect(() => {
    dreamRequest.current += 1;
    const id = dreamRequest.current;

    if (term.length === 0 || searchDreamMentionTargets === undefined) return;

    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      void searchDreamMentionTargets(term, controller.signal)
        .then((targets) => {
          if (dreamRequest.current !== id) return;
          setSettledDreams({ term, items: targets });
        })
        .catch(() => {
          if (dreamRequest.current !== id) return;
          setSettledDreams({ term, items: [] });
        });
    }, PERSON_MENTION_SEARCH_DEBOUNCE_MS);

    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [searchDreamMentionTargets, term]);

  const items = settled !== null && settled.term === term ? settled.items : [];
  const dreamItems =
    settledDreams !== null && settledDreams.term === term ? settledDreams.items : [];
  const loading =
    term.length > 0 &&
    ((searchMentionTargets !== undefined && settled?.term !== term) ||
      (searchDreamMentionTargets !== undefined && settledDreams?.term !== term));

  const exact = items.some((item) => sameName(targetOffer(item), term));
  const showCreate =
    term.length > 0 && onCreatePerson !== undefined && isSafePersonMentionName(term) && !exact;

  const personOffers: readonly PersonMentionOffer[] = [
    ...items.map(targetOffer),
    ...(showCreate ? [createOffer(term)] : []),
  ];
  const dreamOffers: readonly PersonMentionOffer[] = dreamItems.map(dreamOffer);
  const offers: readonly PersonMentionOffer[] = [...personOffers, ...dreamOffers];

  if (activeState.query !== trigger.query) {
    setActiveState({ query: trigger.query, index: 0 });
  }

  const safeIndex = offers.length === 0 ? 0 : Math.min(activeState.index, offers.length - 1);
  const active = offers[safeIndex] ?? null;

  const choose = useCallback(
    (offer: PersonMentionOffer): void => {
      const current = detectPersonMentionTrigger(editor) ?? trigger;
      if (offer.kind === 'create' && onCreatePerson !== undefined) {
        onCreatePerson(offer.name, (person) => {
          if (insertPersonMention(editor, current, { personId: person.id, name: person.name })) {
            onDismiss();
          }
        });
        return;
      }
      if (offer.kind === 'dream') {
        if (insertDreamMention(editor, current, { dreamId: offer.id, title: offer.name })) {
          onDismiss();
        }
        return;
      }
      if (offer.personId === null) return;
      if (insertPersonMention(editor, current, { personId: offer.personId, name: offer.name })) {
        onDismiss();
      }
    },
    [editor, onCreatePerson, onDismiss, trigger],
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
    } catch {
      box.style.removeProperty('--note-menu-left');
      box.style.removeProperty('--note-menu-top');
    }
  }, [editor, trigger.from]);

  useEffect(() => {
    const surface = editor.view.dom;
    surface.setAttribute('aria-controls', PERSON_MENTION_MENU_ID);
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
      ? translate('editor.personMention.suggestionsEmpty')
      : translate('editor.personMention.suggestionsAnnounce', { count: offers.length });

  const emptyMessage =
    term.length === 0
      ? translate('editor.personMention.typeToSearch')
      : loading
        ? translate('editor.personMention.suggestionsLoading')
        : translate('editor.personMention.suggestionsEmpty');

  const renderOption = (offer: PersonMentionOffer, index: number) => (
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
          translate('editor.personMention.createOption', { name: offer.name })
        ) : (
          <>
            <span className="note-person-mention__avatar" aria-hidden="true">
              {offer.kind === 'dream' ? (
                offer.thumbFileId === null ? (
                  '✦'
                ) : (
                  <img src={fileContentUrl(offer.thumbFileId)} alt="" />
                )
              ) : offer.photoFileId === null ? (
                personInitials(offer.name)
              ) : (
                <img src={fileContentUrl(offer.photoFileId)} alt="" />
              )}
            </span>
            <bdi>{offer.name}</bdi>
          </>
        )}
      </span>
      {offer.kind === 'create' ? (
        <span className="note-slash__description">
          {translate('editor.personMention.createOptionHint')}
        </span>
      ) : offer.kind === 'dream' ? (
        <span className="note-slash__description">{translate('editor.dreamMention.kind')}</span>
      ) : offer.nickname === null || offer.nickname.trim().length === 0 ? null : (
        <span className="note-slash__description">
          <bdi>{offer.nickname}</bdi>
        </span>
      )}
    </div>
  );

  return (
    <div className="note-slash note-person-mention-menu" ref={boxRef}>
      <p className="note-editor__sr-only" role="status" aria-live="polite">
        {status}
      </p>
      <div
        id={PERSON_MENTION_MENU_ID}
        className="note-slash__list"
        role="listbox"
        aria-label={
          dreamOffers.length > 0
            ? translate('editor.dreamMention.suggestionsLabel')
            : translate('editor.personMention.suggestionsLabel')
        }
      >
        {personOffers.length === 0 && dreamOffers.length === 0 ? (
          <p className="note-slash__empty">{emptyMessage}</p>
        ) : (
          <>
            {personOffers.length === 0 ? null : (
              <div role="group" aria-label={translate('editor.dreamMention.peopleGroup')}>
                <p className="note-slash__hint" aria-hidden="true">
                  {translate('editor.dreamMention.peopleGroup')}
                </p>
                {personOffers.map((offer, index) => renderOption(offer, index))}
              </div>
            )}
            {dreamOffers.length === 0 ? null : (
              <div role="group" aria-label={translate('editor.dreamMention.group')}>
                <p className="note-slash__hint" aria-hidden="true">
                  {translate('editor.dreamMention.group')}
                </p>
                {dreamOffers.map((offer, index) =>
                  renderOption(offer, personOffers.length + index),
                )}
              </div>
            )}
          </>
        )}
      </div>
      <p className="note-slash__hint">{translate('editor.personMention.suggestionsHint')}</p>
    </div>
  );
}
