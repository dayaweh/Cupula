import type { ChangePasswordInput, Status } from '@cupula/contracts';
import { useQueryClient } from '@tanstack/react-query';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { isApiError, onSessionSignal } from '../api/client.ts';
import * as api from '../api/resources.ts';

/**
 * Em que pé está o acesso:
 * - `loading`: consultando `GET /status`;
 * - `unreachable`: o servidor não respondeu;
 * - `setup`: primeiro acesso, ainda não existe senha mestra;
 * - `login`: cofre fechado ou sem sessão;
 * - `ready`: sessão válida (pode estar `locked`).
 */
export type SessionPhase = 'loading' | 'unreachable' | 'setup' | 'login' | 'ready';

interface SessionState {
  phase: SessionPhase;
  locked: boolean;
  version: string;
}

export interface SessionContextValue extends SessionState {
  /** Refaz a consulta ao servidor (botão "tentar de novo"). */
  retry: () => void;
  // A senha passa por aqui só como argumento: nunca fica em estado, armazenamento ou log.
  setup: (password: string) => Promise<void>;
  login: (password: string) => Promise<void>;
  unlock: (password: string) => Promise<void>;
  changePassword: (input: ChangePasswordInput) => Promise<void>;
  lock: () => Promise<void>;
  logout: () => Promise<void>;
}

const SessionContext = createContext<SessionContextValue | null>(null);

function fromStatus(status: Status): SessionState {
  const { version } = status;
  if (status.state === 'uninitialized') return { phase: 'setup', locked: false, version };
  if (status.state === 'sealed' || !status.authenticated) {
    return { phase: 'login', locked: false, version };
  }
  return { phase: 'ready', locked: status.locked, version };
}

const LOADING: SessionState = { phase: 'loading', locked: false, version: '' };

export interface SessionProviderProps {
  /** Estado já conhecido: os testes usam para montar a casca sem esperar o servidor. */
  initialStatus?: Status | undefined;
  children: ReactNode;
}

/** Dono do estado da sessão. O servidor é a autoridade; aqui só se acompanha o que ele diz. */
export function SessionProvider({ initialStatus, children }: SessionProviderProps) {
  const queryClient = useQueryClient();
  const [state, setState] = useState<SessionState>(() =>
    initialStatus ? fromStatus(initialStatus) : LOADING,
  );
  const [attempt, setAttempt] = useState(0);
  const skipFirstCheck = initialStatus !== undefined && attempt === 0;

  useEffect(() => {
    if (skipFirstCheck) return;
    const controller = new AbortController();
    api.getStatus(controller.signal).then(
      (status) => {
        setState(fromStatus(status));
      },
      () => {
        if (!controller.signal.aborted) {
          setState((current) => ({ ...current, phase: 'unreachable' }));
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [attempt, skipFirstCheck]);

  // 401 em qualquer chamada: a sessão acabou. 423: bloqueou; a tela atual fica montada por baixo.
  useEffect(
    () =>
      onSessionSignal((signal) => {
        if (signal === 'locked') {
          setState((current) =>
            current.phase === 'ready' ? { ...current, locked: true } : current,
          );
          return;
        }
        queryClient.clear();
        setState((current) =>
          current.phase === 'ready' ? { ...current, phase: 'login', locked: false } : current,
        );
      }),
    [queryClient],
  );

  const enter = useCallback(() => {
    // Nada de uma sessão anterior sobrevive no cache.
    queryClient.clear();
    setState((current) => ({ ...current, phase: 'ready', locked: false }));
  }, [queryClient]);

  const leave = useCallback(() => {
    queryClient.clear();
    setState((current) => ({ ...current, phase: 'login', locked: false }));
  }, [queryClient]);

  const value = useMemo<SessionContextValue>(
    () => ({
      ...state,
      retry: () => {
        setState((current) => ({ ...current, phase: 'loading' }));
        setAttempt((current) => current + 1);
      },
      setup: async (password) => {
        await api.setupVault(password);
        enter();
      },
      login: async (password) => {
        await api.login(password);
        enter();
      },
      unlock: async (password) => {
        try {
          await api.unlock(password);
        } catch (error) {
          // Sessão expirou enquanto estava bloqueada: só resta entrar de novo. Senha errada
          // também é 401, mas vem com a mensagem de autenticação e mantém a tela.
          if (isApiError(error) && error.status === 401) {
            const status = await api.getStatus().catch(() => null);
            if (status && !status.authenticated) leave();
          }
          throw error;
        }
        setState((current) => ({ ...current, locked: false }));
        // O que falhou com 423 enquanto estava bloqueado é buscado de novo.
        void queryClient.invalidateQueries();
      },
      changePassword: async (input) => {
        await api.changePassword(input);
      },
      lock: async () => {
        try {
          await api.lock();
        } catch (error) {
          if (isApiError(error) && error.status === 401) {
            leave();
            return;
          }
          if (!isApiError(error) || error.status !== 423) throw error;
        }
        setState((current) => ({ ...current, locked: true }));
      },
      logout: async () => {
        try {
          await api.logout();
        } catch (error) {
          if (!isApiError(error) || error.status !== 401) throw error;
        }
        leave();
      },
    }),
    [state, enter, leave, queryClient],
  );

  return <SessionContext value={value}>{children}</SessionContext>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession precisa estar dentro de <SessionProvider>.');
  return context;
}
