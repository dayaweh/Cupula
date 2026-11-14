import { cva, type VariantProps } from 'class-variance-authority';
import { CircleAlert, CircleCheck, Info, TriangleAlert, X } from 'lucide-react';
import { Toast as ToastPrimitive } from 'radix-ui';
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cn } from '../lib/cn.ts';
import { IconButton } from './button.tsx';

const toastVariants = cva(
  'pointer-events-auto relative grid grid-cols-[auto_minmax(0,1fr)_auto] items-start gap-3 rounded-lg border bg-surface p-3.5 pr-2.5 text-ink shadow-3 ' +
    'data-[state=closed]:animate-toast-out data-[state=open]:animate-toast-in ' +
    'data-[swipe=move]:translate-x-(--radix-toast-swipe-move-x) data-[swipe=end]:animate-toast-out',
  {
    variants: {
      tone: {
        neutral: 'border-line-strong [&>svg]:text-ink-3',
        success: 'border-success-mid [&>svg]:text-success-ink',
        warning: 'border-warning-mid [&>svg]:text-warning-ink',
        danger: 'border-danger-mid [&>svg]:text-danger-ink',
        info: 'border-info-mid [&>svg]:text-info-ink',
      },
    },
    defaultVariants: { tone: 'neutral' },
  },
);

type ToastTone = NonNullable<VariantProps<typeof toastVariants>['tone']>;

const toneIcons = {
  neutral: Info,
  success: CircleCheck,
  warning: TriangleAlert,
  danger: CircleAlert,
  info: Info,
} as const;

export interface ToastOptions {
  title: string;
  description?: string;
  tone?: ToastTone;
  /** Milissegundos na tela. Padrão: 5000. */
  duration?: number;
  /** Ação opcional. `altText` descreve um caminho alternativo para leitores de tela. */
  action?: { label: string; altText: string; onClick: () => void };
}

interface ToastEntry extends ToastOptions {
  id: number;
  open: boolean;
}

interface ToastContextValue {
  toast: (options: ToastOptions) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

/** Atalho que leva o foco à região de avisos. O Radix Toast escuta por ele no documento. */
export const TOAST_HOTKEY_LABEL = 'F8';

export interface ToastProviderProps {
  /** Nome da região de avisos. `{hotkey}` vira o atalho que leva o foco até ela (F8). */
  regionLabel: string;
  closeLabel: string;
  children: ReactNode;
}

/**
 * Fila de avisos. A região é um `role="region"` nomeado e cada aviso é
 * anunciado por aria-live (cortesia do primitivo do Radix). O atalho também é
 * do Radix: a região é focável e o F8 leva o foco até ela. O rótulo chega com
 * `{hotkey}` porque quem chama não conhece o atalho; a interpolação é feita
 * aqui também para o anúncio do aria-live, que recebe o nome pelo Provider.
 */
export function ToastProvider({ regionLabel, closeLabel, children }: ToastProviderProps) {
  const label = regionLabel.replace('{hotkey}', TOAST_HOTKEY_LABEL);
  const hotkey = [TOAST_HOTKEY_LABEL];
  const [toasts, setToasts] = useState<ToastEntry[]>([]);
  const nextId = useRef(0);

  const toast = useCallback((options: ToastOptions) => {
    nextId.current += 1;
    const id = nextId.current;
    // No máximo quatro na tela: os mais antigos saem.
    setToasts((current) => [...current, { ...options, id, open: true }].slice(-4));
  }, []);

  const dismiss = useCallback((id: number) => {
    setToasts((current) =>
      current.map((entry) => (entry.id === id ? { ...entry, open: false } : entry)),
    );
    // Dá tempo para a animação de saída antes de tirar da lista.
    window.setTimeout(() => {
      setToasts((current) => current.filter((entry) => entry.id !== id));
    }, 400);
  }, []);

  const value = useMemo(() => ({ toast }), [toast]);

  return (
    <ToastContext value={value}>
      <ToastPrimitive.Provider label={label} swipeDirection="right">
        {children}
        {toasts.map((entry) => {
          const tone = entry.tone ?? 'neutral';
          const Icon = toneIcons[tone];
          return (
            <ToastPrimitive.Root
              key={entry.id}
              open={entry.open}
              duration={entry.duration ?? 5000}
              type={tone === 'danger' ? 'foreground' : 'background'}
              onOpenChange={(open) => {
                if (!open) dismiss(entry.id);
              }}
              className={toastVariants({ tone })}
            >
              <Icon aria-hidden="true" className="mt-0.5 size-5 shrink-0" />
              <div className="grid min-w-0 gap-0.5">
                <ToastPrimitive.Title className="text-md font-semibold">
                  {entry.title}
                </ToastPrimitive.Title>
                {entry.description ? (
                  <ToastPrimitive.Description className="text-sm text-ink-2">
                    {entry.description}
                  </ToastPrimitive.Description>
                ) : null}
                {entry.action ? (
                  <ToastPrimitive.Action
                    altText={entry.action.altText}
                    onClick={entry.action.onClick}
                    className="mt-1.5 justify-self-start rounded-sm text-sm font-semibold text-action-ink underline decoration-line-strong underline-offset-4 hover:decoration-action"
                  >
                    {entry.action.label}
                  </ToastPrimitive.Action>
                ) : null}
              </div>
              <ToastPrimitive.Close asChild>
                <IconButton label={closeLabel} size="sm" className="-mt-1">
                  <X aria-hidden="true" />
                </IconButton>
              </ToastPrimitive.Close>
            </ToastPrimitive.Root>
          );
        })}
        <ToastPrimitive.Viewport
          label={label}
          hotkey={hotkey}
          className={cn(
            'pointer-events-none fixed right-0 bottom-0 z-[60] flex w-full max-w-sm flex-col gap-2 p-4 outline-none',
          )}
        />
      </ToastPrimitive.Provider>
    </ToastContext>
  );
}

export function useToast(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) throw new Error('useToast precisa estar dentro de <ToastProvider>.');
  return context;
}
