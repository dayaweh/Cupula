import { useT } from '@cupula/i18n/react';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogTitle,
  Button,
  Card,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  IconButton,
  Input,
  cn,
} from '@cupula/ui';
import { ArrowDown, ArrowUp, Ban, Pencil, Trash2 } from 'lucide-react';
import { useId, useRef, useState, type ReactNode, type SyntheticEvent } from 'react';

/* ---------- Bloco de uma seção ---------- */

export interface SettingsCardProps {
  title?: string;
  description?: ReactNode;
  /** Ação à direita do título (ex.: "Nova tag"). */
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}

/** Cartão de configurações: título pequeno, explicação e o conteúdo. */
export function SettingsCard({
  title,
  description,
  action,
  children,
  className,
}: SettingsCardProps) {
  const headingId = useId();
  return (
    <Card
      padding="lg"
      role={title ? 'group' : undefined}
      aria-labelledby={title ? headingId : undefined}
      className={className}
    >
      {title || action ? (
        <div className="mb-4 flex flex-wrap items-start justify-between gap-x-4 gap-y-3">
          <div className="grid min-w-0 flex-1 basis-60 gap-1">
            {title ? (
              <h3 id={headingId} className="font-display text-lg leading-snug font-medium text-ink">
                {title}
              </h3>
            ) : null}
            {description ? <p className="text-md text-pretty text-ink-2">{description}</p> : null}
          </div>
          {action}
        </div>
      ) : null}
      {children}
    </Card>
  );
}

/* ---------- Cor ---------- */

/** Bolinha com a cor escolhida pela pessoa; sem cor, um tom neutro do papel. */
export function ColorDot({ color, className }: { color: string | null; className?: string }) {
  return (
    <span
      aria-hidden="true"
      className={cn(
        'size-3.5 shrink-0 rounded-full border border-line-strong',
        color === null && 'bg-surface-3',
        className,
      )}
      style={color === null ? undefined : { backgroundColor: color }}
    />
  );
}

interface ColorFieldProps {
  value: string | null;
  onChange: (color: string | null) => void;
}

/**
 * Escolha de cor pelo seletor nativo do sistema (a cor é um dado da pessoa, não um token).
 * O `<input type="color">` fica invisível por cima da amostra; "sem cor" é um estado nosso,
 * porque o controle nativo sempre tem algum valor.
 */
function ColorField({ value, onChange }: ColorFieldProps) {
  const t = useT();
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <label htmlFor={id} className="text-md font-medium text-ink">
        {t('settings.entity.color')}
      </label>
      <div className="flex flex-wrap items-center gap-3">
        <span className="relative grid h-control-md w-14 place-items-center rounded-md border border-control bg-surface shadow-relief transition-[border-color] duration-(--dur-1) ease-soft hover:border-ink-3 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus">
          {value === null ? (
            <Ban aria-hidden="true" className="size-4 text-ink-3" />
          ) : (
            <span
              aria-hidden="true"
              className="size-full rounded-[7px] border-2 border-surface"
              style={{ backgroundColor: value }}
            />
          )}
          <input
            id={id}
            type="color"
            defaultValue={value ?? undefined}
            aria-describedby={`${id}-value`}
            className="absolute inset-0 size-full cursor-pointer opacity-0"
            onChange={(event) => {
              onChange(event.target.value);
            }}
          />
        </span>
        <span id={`${id}-value`} className="text-sm text-ink-2 tabular-nums">
          {value ?? t('settings.entity.colorNone')}
        </span>
        {value === null ? null : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onChange(null);
            }}
          >
            {t('settings.entity.colorClear')}
          </Button>
        )}
      </div>
    </div>
  );
}

/* ---------- Diálogo de criar e editar (nome + cor) ---------- */

export interface EntityValues {
  name: string;
  color: string | null;
}

export interface EntityDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  initial: EntityValues;
  maxNameLength: number;
  submitLabel: string;
  pending: boolean;
  /** Erro vindo do servidor para o campo nome (ex.: nome repetido). */
  nameError?: string | undefined;
  onSubmit: (values: EntityValues) => void;
}

function EntityForm({
  title,
  initial,
  maxNameLength,
  submitLabel,
  pending,
  nameError,
  onSubmit,
  onCancel,
}: Omit<EntityDialogProps, 'open' | 'onOpenChange'> & { onCancel: () => void }) {
  const t = useT();
  const [name, setName] = useState(initial.name);
  const [color, setColor] = useState(initial.color);
  const [localError, setLocalError] = useState<string | undefined>(undefined);
  const [submittedName, setSubmittedName] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  // O erro do servidor vale para o nome que foi enviado; ao editar o campo, some.
  const serverError = nameError && submittedName === name.trim() ? nameError : undefined;

  const submit = (event: SyntheticEvent) => {
    event.preventDefault();
    const clean = name.trim();
    if (clean.length === 0) {
      setLocalError(t('settings.entity.nameRequired'));
      input.current?.focus();
      return;
    }
    setLocalError(undefined);
    setSubmittedName(clean);
    onSubmit({ name: clean, color });
  };

  return (
    <form noValidate className="grid gap-5" onSubmit={submit}>
      <DialogHeader>
        <DialogTitle>{title}</DialogTitle>
        <DialogDescription>{t('settings.entity.formDescription')}</DialogDescription>
      </DialogHeader>
      <Field label={t('settings.entity.name')} error={localError ?? serverError} required>
        <Input
          ref={input}
          value={name}
          maxLength={maxNameLength}
          autoComplete="off"
          onChange={(event) => {
            setName(event.target.value);
            setLocalError(undefined);
          }}
        />
      </Field>
      <ColorField value={color} onChange={setColor} />
      <DialogFooter>
        <Button variant="secondary" onClick={onCancel}>
          {t('common.cancel')}
        </Button>
        <Button type="submit" loading={pending}>
          {submitLabel}
        </Button>
      </DialogFooter>
    </form>
  );
}

/** Diálogo de nome e cor, usado por tags e por áreas da vida. */
export function EntityDialog({ open, onOpenChange, ...form }: EntityDialogProps) {
  const t = useT();
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent closeLabel={t('common.close')} size="sm">
        <EntityForm
          {...form}
          onCancel={() => {
            onOpenChange(false);
          }}
        />
      </DialogContent>
    </Dialog>
  );
}

/* ---------- Confirmação de exclusão ---------- */

export interface ConfirmDeleteProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  onConfirm: () => void;
}

export function ConfirmDelete({
  open,
  onOpenChange,
  title,
  description,
  onConfirm,
}: ConfirmDeleteProps) {
  const t = useT();
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <div className="grid gap-1.5">
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
        </div>
        <div className="mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <AlertDialogCancel asChild>
            <Button variant="secondary">{t('common.cancel')}</Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button variant="danger" onClick={onConfirm}>
              {t('common.delete')}
            </Button>
          </AlertDialogAction>
        </div>
      </AlertDialogContent>
    </AlertDialog>
  );
}

/* ---------- Lista de itens com nome e cor ---------- */

export interface EntityItem {
  id: string;
  name: string;
  color: string | null;
}

export interface EntityListProps<T extends EntityItem> {
  items: readonly T[];
  /** Nome acessível da lista. */
  label: string;
  editLabel: (name: string) => string;
  deleteLabel: (name: string) => string;
  onEdit: (item: T) => void;
  onDelete: (item: T) => void;
  /** Com reordenação: rótulos e ação dos botões de subir e descer. */
  move?: {
    upLabel: (name: string) => string;
    downLabel: (name: string) => string;
    onMove: (index: number, direction: -1 | 1) => void;
    disabled: boolean;
  };
}

export function EntityList<T extends EntityItem>({
  items,
  label,
  editLabel,
  deleteLabel,
  onEdit,
  onDelete,
  move,
}: EntityListProps<T>) {
  return (
    <ul aria-label={label} className="-mx-2 divide-y divide-line">
      {items.map((item, index) => (
        <li key={item.id} className="flex min-h-row items-center gap-3 px-2 py-1.5">
          <ColorDot color={item.color} />
          <span className="min-w-0 flex-1 truncate text-base text-ink">{item.name}</span>
          <div className="flex shrink-0 items-center gap-0.5">
            {move ? (
              <>
                <IconButton
                  size="sm"
                  label={move.upLabel(item.name)}
                  disabled={move.disabled || index === 0}
                  onClick={() => {
                    move.onMove(index, -1);
                  }}
                >
                  <ArrowUp aria-hidden="true" />
                </IconButton>
                <IconButton
                  size="sm"
                  label={move.downLabel(item.name)}
                  disabled={move.disabled || index === items.length - 1}
                  onClick={() => {
                    move.onMove(index, 1);
                  }}
                >
                  <ArrowDown aria-hidden="true" />
                </IconButton>
              </>
            ) : null}
            <IconButton
              size="sm"
              label={editLabel(item.name)}
              onClick={() => {
                onEdit(item);
              }}
            >
              <Pencil aria-hidden="true" />
            </IconButton>
            <IconButton
              size="sm"
              label={deleteLabel(item.name)}
              onClick={() => {
                onDelete(item);
              }}
            >
              <Trash2 aria-hidden="true" />
            </IconButton>
          </div>
        </li>
      ))}
    </ul>
  );
}
