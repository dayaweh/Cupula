import { type EditorDoc, type PageDetail } from '@cupula/contracts';
import type { SaveState } from '@cupula/editor';
import { t } from '@cupula/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  contentStateOf,
  notesKeys,
  useSavePageContent,
  useSessionEndSnapshot,
} from '../../api/notes-hooks.ts';
import {
  createPageVersion,
  getPage,
  isPageContentConflict,
  savePageContent,
  type PageContentConflictError,
} from '../../api/notes.ts';
import type { ConflictAction } from './conflict-bar.tsx';

export const NOTE_AUTOSAVE_DELAY_MS = 800;

export const NOTE_HIDDEN_SESSION_END_MS = 5 * 60_000;

const pendingFlushes = new Map<string, () => Promise<boolean>>();

export function registerPendingSaveFlush(
  pageId: string,
  flush: () => Promise<boolean>,
): () => void {
  pendingFlushes.set(pageId, flush);
  return () => {
    if (pendingFlushes.get(pageId) === flush) pendingFlushes.delete(pageId);
  };
}

export async function flushPendingSave(pageId: string): Promise<boolean> {
  const flush = pendingFlushes.get(pageId);
  return flush === undefined ? true : flush();
}

export interface NoteAutosaveOptions {
  readonly pageId: string;
  readonly doc: EditorDoc;
  readonly revision: number;
  readonly readOnly?: boolean | undefined;
}

export interface NoteAutosave {
  readonly doc: EditorDoc;
  readonly revision: number;
  readonly state: SaveState;
  readonly conflict: PageContentConflictError | null;
  readonly conflictBusy: ConflictAction | null;
  onDocChange(doc: EditorDoc): void;
  flush(): void;
  flushForRestore: () => Promise<number | null>;
  flushBeforeTrash: () => Promise<boolean>;
  adoptRestored: (page: PageDetail) => void;
  retry(): void;
  readonly freeze: () => void;
  keepMine(): Promise<boolean>;
  useServer(): Promise<boolean>;
  saveConflictCopy(): Promise<boolean>;
}

export function useNoteAutosave({
  pageId,
  doc: serverDoc,
  revision: serverRevision,
  readOnly = false,
}: NoteAutosaveOptions): NoteAutosave {
  const client = useQueryClient();
  const save = useSavePageContent();

  const [doc, setDoc] = useState(serverDoc);
  const [revision, setRevision] = useState(serverRevision);
  const [state, setState] = useState<SaveState>('saved');
  const [conflict, setConflict] = useState<PageContentConflictError | null>(null);
  const [conflictBusy, setConflictBusy] = useState<ConflictAction | null>(null);

  const docRef = useRef(serverDoc);
  const baseRevision = useRef(serverRevision);
  const dirty = useRef(false);
  const saving = useRef(false);
  const flushWanted = useRef(false);
  const timer = useRef<number | null>(null);
  const conflictRef = useRef<PageContentConflictError | null>(null);
  const frozen = useRef(false);
  const inflight = useRef<Promise<boolean> | null>(null);
  const sessionEdited = useRef(false);
  const sessionEndSent = useRef(false);
  const requestSessionEnd = useSessionEndSnapshot(pageId);
  const saveNowRef = useRef<() => Promise<boolean>>(() => Promise.resolve(true));

  const schedule = useCallback(() => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => {
      timer.current = null;
      void saveNowRef.current();
    }, NOTE_AUTOSAVE_DELAY_MS);
  }, []);

  const applyError = useCallback((error: unknown) => {
    if (isPageContentConflict(error)) {
      conflictRef.current = error;
      setConflict(error);
      setState('conflict');
      return;
    }
    setState('error');
  }, []);

  const adopt = useCallback((page: PageDetail) => {
    frozen.current = false;
    docRef.current = page.doc;
    baseRevision.current = page.revision;
    dirty.current = false;
    flushWanted.current = false;
    setDoc(page.doc);
    setRevision(page.revision);
    setState('saved');
  }, []);

  const saveNow = useCallback((): Promise<boolean> => {
    if (readOnly || frozen.current) return Promise.resolve(true);
    if (conflictRef.current !== null) return Promise.resolve(false);
    if (!dirty.current) return Promise.resolve(true);
    if (saving.current) return inflight.current ?? Promise.resolve(false);

    const run = (async (): Promise<boolean> => {
      const candidate = docRef.current;
      saving.current = true;
      setState('saving');
      let succeeded = false;
      let drained = true;

      try {
        const result = await save.mutateAsync({
          pageId,
          input: { baseRevision: baseRevision.current, doc: candidate },
        });
        baseRevision.current = result.revision;
        succeeded = true;
        if (docRef.current === candidate) {
          dirty.current = false;
          setState('saved');
        } else {
          setState('unsaved');
        }
      } catch (error) {
        applyError(error);
      } finally {
        saving.current = false;
        inflight.current = null;
        if (succeeded && dirty.current) {
          if (flushWanted.current) {
            flushWanted.current = false;
            drained = await saveNowRef.current();
          } else {
            schedule();
          }
        } else if (!succeeded) {
          flushWanted.current = false;
        }
      }
      return succeeded && drained && !dirty.current;
    })();

    inflight.current = run;
    return run;
  }, [applyError, pageId, readOnly, save, schedule]);

  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const onDocChange = useCallback(
    (next: EditorDoc) => {
      if (frozen.current) return;
      docRef.current = next;
      setDoc(next);
      if (readOnly) return;
      dirty.current = true;
      sessionEdited.current = true;
      sessionEndSent.current = false;
      if (conflictRef.current === null) {
        setState('unsaved');
        schedule();
      }
    },
    [readOnly, schedule],
  );

  const flush = useCallback(() => {
    if (readOnly || frozen.current) return;
    if (dirty.current) flushWanted.current = true;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    void saveNowRef.current();
  }, [readOnly]);

  const flushForRestore = useCallback(async (): Promise<number | null> => {
    if (readOnly || frozen.current) return baseRevision.current;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (dirty.current) flushWanted.current = true;
    const saved = await saveNowRef.current();
    if (!saved || dirty.current) return null;
    return baseRevision.current;
  }, [readOnly]);

  const flushBeforeTrash = useCallback(async (): Promise<boolean> => {
    return (await flushForRestore()) !== null;
  }, [flushForRestore]);

  const finishSession = useCallback(() => {
    if (readOnly || frozen.current || !sessionEdited.current || sessionEndSent.current) return;
    sessionEndSent.current = true;
    void (async () => {
      const revision = await flushForRestore();
      if (revision === null) {
        sessionEndSent.current = false;
        return;
      }
      try {
        await requestSessionEnd();
      } catch {
        // Falhar aqui não muda o que a pessoa vê: o documento já está salvo.
      }
    })();
  }, [flushForRestore, readOnly, requestSessionEnd]);

  const retry = useCallback(() => {
    if (readOnly || frozen.current || conflictRef.current !== null) return;
    dirty.current = true;
    setState('unsaved');
    void saveNowRef.current();
  }, [readOnly]);

  const freeze = useCallback(() => {
    frozen.current = true;
    dirty.current = false;
    flushWanted.current = false;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
  }, []);

  const keepMine = useCallback(async (): Promise<boolean> => {
    const active = conflictRef.current;
    if (active === null) return false;

    setConflictBusy('keep');
    baseRevision.current = Math.max(baseRevision.current, active.currentRevision);
    conflictRef.current = null;
    setConflict(null);
    dirty.current = true;
    setState('unsaved');
    await saveNowRef.current();
    setConflictBusy(null);
    return !dirty.current;
  }, []);

  const useServer = useCallback(async (): Promise<boolean> => {
    if (conflictRef.current === null) return false;

    setConflictBusy('server');
    try {
      const page = await getPage(pageId);
      client.setQueryData(notesKeys.page(pageId), page);
      client.setQueryData(notesKeys.pageContent(pageId), contentStateOf(page));
      conflictRef.current = null;
      setConflict(null);
      adopt(page);
      return true;
    } catch (error) {
      applyError(error);
      return false;
    } finally {
      setConflictBusy(null);
    }
  }, [adopt, applyError, client, pageId]);

  const adoptRestored = useCallback(
    (page: PageDetail) => {
      conflictRef.current = null;
      setConflict(null);
      adopt(page);
    },
    [adopt],
  );

  const saveConflictCopy = useCallback(async (): Promise<boolean> => {
    if (conflictRef.current === null) return false;

    setConflictBusy('copy');
    try {
      const server = await getPage(pageId);
      await createPageVersion(pageId, { label: t('notes.conflict.serverCopyLabel') });

      const mine = docRef.current;
      const saved = await savePageContent(pageId, {
        baseRevision: server.revision,
        doc: mine,
      });
      baseRevision.current = saved.revision;

      await createPageVersion(pageId, { label: t('notes.conflict.copyLabel') });

      const restored = await savePageContent(pageId, {
        baseRevision: saved.revision,
        doc: server.doc,
      });

      const finalPage: PageDetail = {
        ...server,
        doc: server.doc,
        revision: restored.revision,
        contentUpdatedAt: restored.updatedAt,
        updatedAt: restored.updatedAt,
      };
      client.setQueryData(notesKeys.page(pageId), finalPage);
      client.setQueryData(notesKeys.pageContent(pageId), contentStateOf(finalPage));
      adoptRestored(finalPage);
      await client.invalidateQueries({ queryKey: notesKeys.versions(pageId) });
      return true;
    } catch (error) {
      applyError(error);
      return false;
    } finally {
      setConflictBusy(null);
    }
  }, [adoptRestored, applyError, client, pageId]);

  useEffect(() => {
    if (readOnly) {
      if (serverRevision !== revision && !dirty.current) {
        docRef.current = serverDoc;
        baseRevision.current = serverRevision;
        setDoc(serverDoc);
        setRevision(serverRevision);
        setState('saved');
      }
      return;
    }
    if (!dirty.current && serverRevision !== baseRevision.current) {
      docRef.current = serverDoc;
      baseRevision.current = serverRevision;
      setDoc(serverDoc);
      setRevision(serverRevision);
      setState('saved');
    }
  }, [readOnly, revision, serverDoc, serverRevision]);

  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);
  const finishSessionRef = useRef(finishSession);
  useEffect(() => {
    finishSessionRef.current = finishSession;
  }, [finishSession]);

  useEffect(() => {
    let hiddenTimer: number | null = null;

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') {
        flushRef.current();
        if (hiddenTimer !== null) window.clearTimeout(hiddenTimer);
        hiddenTimer = window.setTimeout(() => {
          hiddenTimer = null;
          finishSessionRef.current();
        }, NOTE_HIDDEN_SESSION_END_MS);
        return;
      }
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
    };
    const onLeave = () => {
      flushRef.current();
      finishSessionRef.current();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
      if (hiddenTimer !== null) {
        window.clearTimeout(hiddenTimer);
        hiddenTimer = null;
      }
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      flushRef.current();
      finishSessionRef.current();
    };
  }, []);

  return {
    doc,
    revision,
    state,
    conflict,
    conflictBusy,
    onDocChange,
    flush,
    flushForRestore,
    flushBeforeTrash,
    adoptRestored,
    retry,
    freeze,
    keepMine,
    useServer,
    saveConflictCopy,
  };
}
