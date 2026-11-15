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

/**
 * Tempo com a aba escondida que conta como "saída" para o retrato de fim de sessão (2.6).
 * Um Alt+Tab rápido não cria versão; cinco minutos escondido, sim.
 */
export const NOTE_HIDDEN_SESSION_END_MS = 5 * 60_000;

/**
 * Flush da nota aberta, registrado por `useNoteAutosave`. A árvore vive na casca e pode
 * mandar para a lixeira a nota que está sendo editada no conteúdo; antes do `DELETE`, ela
 * espera o texto pendente chegar ao servidor (senão o flush do desmonte receberia `404`).
 */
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

/** `true` quando não há nada pendente ou quando o texto pendente foi salvo. */
export async function flushPendingSave(pageId: string): Promise<boolean> {
  const flush = pendingFlushes.get(pageId);
  return flush === undefined ? true : flush();
}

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
  /**
   * Espera a gravação em curso e drena o debounce; devolve a revisão resultante ou `null`
   * quando o texto local não chegou ao servidor (a operação dependente deve parar).
   */
  flushForRestore: () => Promise<number | null>;
  /** Flush antes de mandar esta nota para a lixeira; `false` aborta a exclusão. */
  flushBeforeTrash: () => Promise<boolean>;
  /** Adota o documento devolvido por uma restauração de versão, mesmo com edição pendente. */
  adoptRestored: (page: PageDetail) => void;
  /** Nova tentativa depois de um erro de rede/500. */
  retry(): void;
  /**
   * Desliga o autosave em definitivo para esta montagem (QA-1-01): depois de uma falha fatal
   * do editor, nada mais é gravado — nem o debounce pendente, nem um flush de saída. Só uma
   * restauração de versão (que chama `adoptRestored`) volta a ligar.
   */
  readonly freeze: () => void;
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
  /** Falha fatal do editor: nenhuma gravação de conteúdo sai daqui para frente. */
  const frozen = useRef(false);
  /** Promessa da gravação em curso, para `flush` esperar em vez de duplicar o PATCH. */
  const inflight = useRef<Promise<boolean> | null>(null);
  /** Houve edição desde que esta nota abriu? (evita pedir versão de sessão sem mudança) */
  const sessionEdited = useRef(false);
  /** O retrato de fim de sessão já foi pedido para o estado atual do documento. */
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

  /** Adota o documento do servidor e limpa qualquer estado pendente. */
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
    // Uma gravação em curso já leva o texto mais recente disponível; quem pediu flush espera
    // por ela em vez de disparar uma segunda requisição.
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
        inflight.current = null;
        if (succeeded && dirty.current) {
          if (flushWanted.current) {
            flushWanted.current = false;
            // Quem chamou `flush` quer o documento inteiro no servidor: drena agora.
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
      // Editor já falhou: o documento que ele mandar depois do erro não pode virar PATCH.
      if (frozen.current) return;
      docRef.current = next;
      setDoc(next);
      if (readOnly) return;
      dirty.current = true;
      sessionEdited.current = true;
      sessionEndSent.current = false;
      // Com conflito aberto o autosave fica congelado, mas o texto local continua aceito.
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

  /**
   * Espera a gravação em curso, drena o debounce e devolve a revisão em que a próxima
   * operação (restaurar versão) pode se apoiar. `null` significa que o texto local **não**
   * chegou ao servidor: a operação que depende dele deve parar, não seguir em frente.
   */
  const flushForRestore = useCallback(async (): Promise<number | null> => {
    // Congelado ou somente leitura: não há edição local a salvar; a restauração pode seguir
    // apoiada na revisão que já está no servidor.
    if (readOnly || frozen.current) return baseRevision.current;
    if (timer.current !== null) {
      window.clearTimeout(timer.current);
      timer.current = null;
    }
    if (dirty.current) flushWanted.current = true;
    // `saveNow` já drena tudo o que estava pendente quando `flushWanted` está ligado.
    const saved = await saveNowRef.current();
    if (!saved || dirty.current) return null;
    return baseRevision.current;
  }, [readOnly]);

  /** Flush antes de mandar a nota aberta para a lixeira; `false` aborta a exclusão. */
  const flushBeforeTrash = useCallback(async (): Promise<boolean> => {
    return (await flushForRestore()) !== null;
  }, [flushForRestore]);

  /**
   * Fim de sessão (seção 2.6, REV-1-09): só pede o retrato quando houve edição nesta sessão e
   * depois que o flush confirmou o texto no servidor. A chamada é best-effort e nunca segura a
   * navegação — o texto já está salvo pelo autosave.
   */
  const finishSession = useCallback(() => {
    if (readOnly || frozen.current || !sessionEdited.current || sessionEndSent.current) return;
    sessionEndSent.current = true;
    void (async () => {
      const revision = await flushForRestore();
      if (revision === null) {
        // O texto não chegou ao servidor; um novo fim de sessão pode tentar de novo.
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

  /**
   * Depois de uma falha fatal do editor, o autosave para de existir para esta montagem. O
   * debounce pendente é descartado (é justamente ele que gravava o documento vazio no
   * QA-1-01); um `flush` de saída também não grava. A restauração de versão chama
   * `adoptRestored` → `adopt`, que descongela com o documento que veio do servidor.
   */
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

  /** Adota o documento devolvido por uma restauração de versão, mesmo com edição pendente. */
  const adoptRestored = useCallback(
    (page: PageDetail) => {
      conflictRef.current = null;
      setConflict(null);
      adopt(page);
    },
    [adopt],
  );

  /**
   * "Salvar cópia e usar a do servidor" (seção 2.7), em ordem segura:
   *
   * 1. lê o documento do servidor e **já o guarda como versão** — antes de qualquer escrita;
   * 2. grava o texto local com a revisão lida (a do `409` pode ter envelhecido);
   * 3. cria a versão manual "Cópia em conflito" com o texto local;
   * 4. só depois de (3) confirmar troca o servidor de volta para o documento do passo 1.
   *
   * Qualquer falha antes de (4) mantém o texto local no editor e a barra de conflito aberta;
   * nada é descartado. Assim os dois textos ficam recuperáveis mesmo se a rede cair no meio.
   */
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

  // Saída da rota, aba escondida e janela fechando: adianta o debounce e, quando houve edição,
  // pede o retrato de fim de sessão depois que o texto chegou ao servidor.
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
