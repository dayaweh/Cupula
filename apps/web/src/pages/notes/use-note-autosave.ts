import { type EditorDoc, type PageDetail } from '@cupula/contracts';
import type { SaveState } from '@cupula/editor';
import { t } from '@cupula/i18n';
import { useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef, useState } from 'react';
import { contentStateOf, notesKeys, useSavePageContent } from '../../api/notes-hooks.ts';
import {
  createPageVersion,
  getPage,
  isPageContentConflict,
  savePageContent,
  type PageContentConflictError,
} from '../../api/notes.ts';
import type { ConflictAction } from './conflict-bar.tsx';

/**
 * Autosave de uma nota aberta (contrato da fase 1, seções 2.7, 7.4 e 9.5/E3).
 *
 * - Espera 800 ms depois da última tecla e grava com revisão otimista.
 * - `flush` adianta a gravação quando a pessoa sai da rota, esconde a aba ou fecha a janela;
 *   o texto nunca fica só na memória.
 * - `409` congela o autosave e entrega a barra de conflito. O documento local **não** é
 *   descartado até uma das três saídas ser concluída.
 * - Falha de rede/500 vira estado `error`, com o texto preservado e "tentar de novo".
 */

/** Debounce do autosave (seção 7.4). */
export const NOTE_AUTOSAVE_DELAY_MS = 800;

export interface NoteAutosaveOptions {
  readonly pageId: string;
  /** Documento do servidor; muda quando a página é recarregada ou restaurada. */
  readonly doc: EditorDoc;
  /** Revisão de `page_contents` a que `doc` corresponde. */
  readonly revision: number;
  /** Nota na lixeira: sem edição e sem gravação. */
  readonly readOnly?: boolean | undefined;
}

export interface NoteAutosave {
  /** Documento local mais recente (o que o editor mostra). */
  readonly doc: EditorDoc;
  /** Revisão para o `NoteEditor`; só muda quando o conteúdo vem do servidor. */
  readonly revision: number;
  readonly state: SaveState;
  readonly conflict: PageContentConflictError | null;
  readonly conflictBusy: ConflictAction | null;
  onDocChange(doc: EditorDoc): void;
  /** Adianta o debounce; usado na saída da rota, ao esconder a aba e ao fechar. */
  flush(): void;
  /** Nova tentativa depois de um erro de rede/500. */
  retry(): void;
  /** "Manter a minha": reenvia o texto local com a revisão atual do servidor. */
  keepMine(): Promise<boolean>;
  /** "Usar a do servidor": busca e aplica o documento mais recente. */
  useServer(): Promise<boolean>;
  /** "Salvar cópia": guarda o texto local como versão manual e fica com a do servidor. */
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
  /** Revisão em que o próximo PATCH se apoia (avança a cada gravação efetiva). */
  const baseRevision = useRef(serverRevision);
  const dirty = useRef(false);
  const saving = useRef(false);
  const flushWanted = useRef(false);
  const timer = useRef<number | null>(null);
  const conflictRef = useRef<PageContentConflictError | null>(null);
  const saveNowRef = useRef<() => Promise<void>>(() => Promise.resolve());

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

  /** Adota o documento do servidor e limpa qualquer estado pendente. */
  const adopt = useCallback((page: PageDetail) => {
    docRef.current = page.doc;
    baseRevision.current = page.revision;
    dirty.current = false;
    flushWanted.current = false;
    setDoc(page.doc);
    setRevision(page.revision);
    setState('saved');
  }, []);

  const saveNow = useCallback(async () => {
    if (readOnly || conflictRef.current !== null || !dirty.current || saving.current) return;

    const candidate = docRef.current;
    saving.current = true;
    setState('saving');
    let succeeded = false;

    try {
      const result = await save.mutateAsync({
        pageId,
        input: { baseRevision: baseRevision.current, doc: candidate },
      });
      baseRevision.current = result.revision;
      succeeded = true;
      // Chegou edição nova enquanto a gravação corria? Ela fica para o próximo ciclo.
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
      if (succeeded && dirty.current) {
        if (flushWanted.current) {
          flushWanted.current = false;
          void saveNowRef.current();
        } else {
          schedule();
        }
      } else if (!succeeded) {
        flushWanted.current = false;
      }
    }
  }, [applyError, pageId, readOnly, save, schedule]);

  useEffect(() => {
    saveNowRef.current = saveNow;
  }, [saveNow]);

  const onDocChange = useCallback(
    (next: EditorDoc) => {
      docRef.current = next;
      setDoc(next);
      if (readOnly) return;
      dirty.current = true;
      // Com conflito aberto o autosave fica congelado, mas o texto local continua aceito.
      if (conflictRef.current === null) {
        setState('unsaved');
        schedule();
      }
    },
    [readOnly, schedule],
  );

  const flush = useCallback(() => {
    if (readOnly) return;
    if (dirty.current) flushWanted.current = true;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    void saveNowRef.current();
  }, [readOnly]);

  const retry = useCallback(() => {
    if (readOnly || conflictRef.current !== null) return;
    dirty.current = true;
    setState('unsaved');
    void saveNowRef.current();
  }, [readOnly]);

  const keepMine = useCallback(async (): Promise<boolean> => {
    const active = conflictRef.current;
    if (active === null) return false;

    setConflictBusy('keep');
    // Se uma tentativa de cópia já gravou parte, a revisão em mãos pode ser mais nova.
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

  /**
   * A API da fase 1 cria uma versão a partir do conteúdo **atual** do servidor. Para guardar o
   * texto local, a sequência é: grava o meu, cria a versão manual (que passa a ser a minha) e
   * regrava o documento do servidor por cima. Ao fim, o servidor volta ao que era e a minha
   * cópia fica no histórico com o rótulo "Cópia em conflito" (seção 2.7).
   */
  const saveConflictCopy = useCallback(async (): Promise<boolean> => {
    const active = conflictRef.current;
    if (active === null) return false;

    setConflictBusy('copy');
    try {
      const server = await getPage(pageId);
      const mine = docRef.current;
      const saved = await savePageContent(pageId, {
        baseRevision: active.currentRevision,
        doc: mine,
      });
      baseRevision.current = saved.revision;

      await createPageVersion(pageId, { label: t('notes.conflict.copyLabel') });

      await savePageContent(pageId, {
        baseRevision: saved.revision,
        doc: server.doc,
      });

      const finalPage = await getPage(pageId);
      client.setQueryData(notesKeys.page(pageId), finalPage);
      client.setQueryData(notesKeys.pageContent(pageId), contentStateOf(finalPage));
      conflictRef.current = null;
      setConflict(null);
      adopt(finalPage);
      await client.invalidateQueries({ queryKey: notesKeys.versions(pageId) });
      return true;
    } catch (error) {
      applyError(error);
      return false;
    } finally {
      setConflictBusy(null);
    }
  }, [adopt, applyError, client, pageId]);

  // Documento novo vindo de fora (restauração, recarga ou outra tela): só adota sem edição local.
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

  // Saída da rota, aba escondida e janela fechando: adianta o debounce.
  const flushRef = useRef(flush);
  useEffect(() => {
    flushRef.current = flush;
  }, [flush]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushRef.current();
    };
    const onLeave = () => {
      flushRef.current();
    };

    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onLeave);
    window.addEventListener('beforeunload', onLeave);

    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onLeave);
      window.removeEventListener('beforeunload', onLeave);
      if (timer.current !== null) {
        window.clearTimeout(timer.current);
        timer.current = null;
      }
      flushRef.current();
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
    retry,
    keepMine,
    useServer,
    saveConflictCopy,
  };
}
