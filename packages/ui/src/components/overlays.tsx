import { cva, type VariantProps } from 'class-variance-authority';
import { Check, X } from 'lucide-react';
import {
  AlertDialog as AlertDialogPrimitive,
  Dialog as DialogPrimitive,
  DropdownMenu as MenuPrimitive,
  Popover as PopoverPrimitive,
  Tooltip as TooltipPrimitive,
} from 'radix-ui';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '../lib/cn.ts';
import { ScrollLock } from '../lib/scroll-lock.tsx';
import { IconButton } from './button.tsx';

/*
 * Diálogos sem `Overlay` do Radix: é ele que monta o react-remove-scroll, que
 * injeta um <style> em tempo de execução (proibido pela CSP do app). Aqui o
 * próprio Content ocupa a tela, desenha o véu e monta o <ScrollLock>, que trava
 * a rolagem pelo estilo do elemento. Foco preso, Esc e aria-hidden do
 * resto da página continuam por conta do Radix.
 */

const layer =
  'group/layer fixed inset-0 z-50 outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in';
const veil = 'fixed inset-0 bg-veil';

const panelVariants = cva(
  'relative grid w-full gap-4 rounded-xl border border-line bg-surface p-6 text-ink shadow-3 ' +
    'group-data-[state=closed]/layer:animate-pop-out group-data-[state=open]/layer:animate-pop-in',
  {
    variants: { size: { sm: 'max-w-sm', md: 'max-w-lg', lg: 'max-w-2xl' } },
    defaultVariants: { size: 'md' },
  },
);

/* ---------- Dialog ---------- */

export const Dialog = DialogPrimitive.Root;
export const DialogTrigger = DialogPrimitive.Trigger;
export const DialogClose = DialogPrimitive.Close;

export interface DialogContentProps
  extends
    Omit<ComponentProps<typeof DialogPrimitive.Content>, 'title'>,
    VariantProps<typeof panelVariants> {
  /** Nome acessível do botão de fechar. */
  closeLabel: string;
}

export function DialogContent({
  closeLabel,
  size,
  className,
  children,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Content
        className={cn(layer, 'grid place-items-center overflow-y-auto p-4')}
        {...props}
      >
        <ScrollLock />
        <DialogPrimitive.Close asChild>
          <div aria-hidden="true" className={veil} />
        </DialogPrimitive.Close>
        <div className={cn(panelVariants({ size }), className)}>
          {children}
          <DialogPrimitive.Close asChild>
            <IconButton label={closeLabel} size="sm" className="absolute top-3 right-3">
              <X aria-hidden="true" />
            </IconButton>
          </DialogPrimitive.Close>
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

export function DialogHeader({ className, ...props }: ComponentProps<'div'>) {
  return <div className={cn('grid gap-1.5 pr-8', className)} {...props} />;
}

export function DialogFooter({ className, ...props }: ComponentProps<'div'>) {
  return (
    <div
      className={cn('mt-2 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end', className)}
      {...props}
    />
  );
}

const titleClass = 'font-display text-xl leading-snug font-medium text-ink';
const descriptionClass = 'text-md text-ink-2';

export function DialogTitle({ className, ...props }: ComponentProps<typeof DialogPrimitive.Title>) {
  return <DialogPrimitive.Title className={cn(titleClass, className)} {...props} />;
}

export function DialogDescription({
  className,
  ...props
}: ComponentProps<typeof DialogPrimitive.Description>) {
  return <DialogPrimitive.Description className={cn(descriptionClass, className)} {...props} />;
}

/* ---------- Drawer (gaveta lateral, usada pela navegação no celular) ---------- */

const drawerVariants = cva(
  'fixed inset-y-0 flex max-w-[86vw] flex-col bg-paper-deep text-ink shadow-3 outline-none',
  {
    variants: {
      side: {
        left:
          'left-0 border-r border-line group-data-[state=closed]/layer:animate-slide-out-left ' +
          'group-data-[state=open]/layer:animate-slide-in-left',
      },
      size: { md: 'w-72', lg: 'w-80' },
    },
    defaultVariants: { side: 'left', size: 'md' },
  },
);

export interface DrawerContentProps
  extends
    Omit<ComponentProps<typeof DialogPrimitive.Content>, 'title'>,
    VariantProps<typeof drawerVariants> {
  /** Título só para leitores de tela. */
  title: string;
}

export function DrawerContent({
  title,
  side,
  size,
  className,
  children,
  ...props
}: DrawerContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Content aria-describedby={undefined} className={layer} {...props}>
        <ScrollLock />
        <DialogPrimitive.Close asChild>
          <div aria-hidden="true" className={veil} />
        </DialogPrimitive.Close>
        <div className={cn(drawerVariants({ side, size }), className)}>
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          {children}
        </div>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  );
}

/* ---------- ScreenLayer (tela inteira por cima do app, sem como dispensar) ---------- */

export interface ScreenLayerProps {
  open: boolean;
  /** Nome do diálogo para leitores de tela. */
  title: string;
  className?: string;
  children: ReactNode;
}

/**
 * Cobre o app inteiro com uma tela opaca e prende o foco nela: o que está por
 * baixo continua montado, mas fora da vista e do alcance do teclado. Não fecha
 * com Esc nem com clique; quem decide é o `open`.
 */
export function ScreenLayer({ open, title, className, children }: ScreenLayerProps) {
  return (
    <DialogPrimitive.Root open={open}>
      <DialogPrimitive.Portal>
        <DialogPrimitive.Content
          aria-describedby={undefined}
          onEscapeKeyDown={(event) => {
            event.preventDefault();
          }}
          onPointerDownOutside={(event) => {
            event.preventDefault();
          }}
          onInteractOutside={(event) => {
            event.preventDefault();
          }}
          className={cn(
            'fixed inset-0 z-[80] overflow-y-auto bg-paper text-ink outline-none data-[state=closed]:animate-fade-out data-[state=open]:animate-fade-in',
            className,
          )}
        >
          <ScrollLock />
          <DialogPrimitive.Title className="sr-only">{title}</DialogPrimitive.Title>
          {children}
        </DialogPrimitive.Content>
      </DialogPrimitive.Portal>
    </DialogPrimitive.Root>
  );
}

/* ---------- AlertDialog ---------- */

export const AlertDialog = AlertDialogPrimitive.Root;
export const AlertDialogTrigger = AlertDialogPrimitive.Trigger;
export const AlertDialogAction = AlertDialogPrimitive.Action;
export const AlertDialogCancel = AlertDialogPrimitive.Cancel;

export interface AlertDialogContentProps
  extends ComponentProps<typeof AlertDialogPrimitive.Content>, VariantProps<typeof panelVariants> {}

export function AlertDialogContent({
  size,
  className,
  children,
  ...props
}: AlertDialogContentProps) {
  return (
    <AlertDialogPrimitive.Portal>
      <AlertDialogPrimitive.Content
        className={cn(layer, 'grid place-items-center overflow-y-auto p-4')}
        {...props}
      >
        <ScrollLock />
        <div aria-hidden="true" className={veil} />
        <div className={cn(panelVariants({ size: size ?? 'sm' }), className)}>{children}</div>
      </AlertDialogPrimitive.Content>
    </AlertDialogPrimitive.Portal>
  );
}

export function AlertDialogTitle({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Title>) {
  return <AlertDialogPrimitive.Title className={cn(titleClass, className)} {...props} />;
}

export function AlertDialogDescription({
  className,
  ...props
}: ComponentProps<typeof AlertDialogPrimitive.Description>) {
  return (
    <AlertDialogPrimitive.Description className={cn(descriptionClass, className)} {...props} />
  );
}

/* ---------- Superfície flutuante compartilhada ---------- */

const floating =
  'z-50 rounded-lg border border-line-strong bg-surface text-ink shadow-3 outline-none ' +
  'data-[state=closed]:animate-pop-out data-[state=open]:animate-pop-in';

/* ---------- Popover ---------- */

export const Popover = PopoverPrimitive.Root;
export const PopoverTrigger = PopoverPrimitive.Trigger;
export const PopoverClose = PopoverPrimitive.Close;

const popoverVariants = cva(floating, {
  variants: { size: { sm: 'w-56 p-3', md: 'w-72 p-4', lg: 'w-96 p-5' } },
  defaultVariants: { size: 'md' },
});

export interface PopoverContentProps
  extends ComponentProps<typeof PopoverPrimitive.Content>, VariantProps<typeof popoverVariants> {}

export function PopoverContent({ size, className, sideOffset, ...props }: PopoverContentProps) {
  return (
    <PopoverPrimitive.Portal>
      <PopoverPrimitive.Content
        sideOffset={sideOffset ?? 8}
        collisionPadding={12}
        className={cn(popoverVariants({ size }), className)}
        {...props}
      />
    </PopoverPrimitive.Portal>
  );
}

/* ---------- DropdownMenu ---------- */

/** Não modal de propósito: o modo modal do Radix monta o react-remove-scroll. */
export function DropdownMenu(props: ComponentProps<typeof MenuPrimitive.Root>) {
  return <MenuPrimitive.Root modal={false} {...props} />;
}
export const DropdownMenuTrigger = MenuPrimitive.Trigger;
export const DropdownMenuGroup = MenuPrimitive.Group;
export const DropdownMenuRadioGroup = MenuPrimitive.RadioGroup;

const menuVariants = cva(`${floating} min-w-44 p-1`, {
  variants: { size: { sm: 'text-sm', md: 'text-md' } },
  defaultVariants: { size: 'md' },
});

export interface DropdownMenuContentProps
  extends ComponentProps<typeof MenuPrimitive.Content>, VariantProps<typeof menuVariants> {}

export function DropdownMenuContent({
  size,
  className,
  sideOffset,
  ...props
}: DropdownMenuContentProps) {
  return (
    <MenuPrimitive.Portal>
      <MenuPrimitive.Content
        sideOffset={sideOffset ?? 6}
        collisionPadding={12}
        className={cn(menuVariants({ size }), className)}
        {...props}
      />
    </MenuPrimitive.Portal>
  );
}

const menuItemVariants = cva(
  'relative flex min-h-8 cursor-default items-center gap-2.5 rounded-sm px-2.5 py-1.5 outline-none select-none ' +
    'data-[disabled]:pointer-events-none data-[disabled]:opacity-50 [&_svg]:size-4 [&_svg]:shrink-0',
  {
    variants: {
      tone: {
        default: 'text-ink data-[highlighted]:bg-surface-3 [&_svg]:text-ink-3',
        danger: 'text-danger-ink data-[highlighted]:bg-danger-soft',
      },
      inset: { true: 'pl-8', false: '' },
    },
    defaultVariants: { tone: 'default', inset: false },
  },
);

export interface DropdownMenuItemProps
  extends ComponentProps<typeof MenuPrimitive.Item>, VariantProps<typeof menuItemVariants> {}

export function DropdownMenuItem({ tone, inset, className, ...props }: DropdownMenuItemProps) {
  return (
    <MenuPrimitive.Item className={cn(menuItemVariants({ tone, inset }), className)} {...props} />
  );
}

export function DropdownMenuCheckboxItem({
  className,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.CheckboxItem>) {
  return (
    <MenuPrimitive.CheckboxItem
      className={cn(menuItemVariants({ inset: true }), className)}
      {...props}
    >
      <MenuPrimitive.ItemIndicator className="absolute left-2.5 grid place-items-center">
        <Check aria-hidden="true" />
      </MenuPrimitive.ItemIndicator>
      {children}
    </MenuPrimitive.CheckboxItem>
  );
}

export function DropdownMenuRadioItem({
  className,
  children,
  ...props
}: ComponentProps<typeof MenuPrimitive.RadioItem>) {
  return (
    <MenuPrimitive.RadioItem
      className={cn(menuItemVariants({ inset: true }), className)}
      {...props}
    >
      <MenuPrimitive.ItemIndicator className="absolute left-2.5 grid place-items-center">
        <Check aria-hidden="true" />
      </MenuPrimitive.ItemIndicator>
      {children}
    </MenuPrimitive.RadioItem>
  );
}

export function DropdownMenuLabel({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Label>) {
  return (
    <MenuPrimitive.Label
      className={cn('px-2.5 pt-2 pb-1 text-xs font-medium text-ink-3', className)}
      {...props}
    />
  );
}

export function DropdownMenuSeparator({
  className,
  ...props
}: ComponentProps<typeof MenuPrimitive.Separator>) {
  return <MenuPrimitive.Separator className={cn('mx-1 my-1 h-px bg-line', className)} {...props} />;
}

/* ---------- Tooltip ---------- */

export const TooltipProvider = TooltipPrimitive.Provider;

const tooltipVariants = cva(
  'z-50 max-w-64 rounded-sm bg-ink font-medium text-paper shadow-2 ' +
    'data-[state=closed]:animate-fade-out data-[state=delayed-open]:animate-pop-in data-[state=instant-open]:animate-fade-in',
  {
    variants: { size: { sm: 'px-2 py-1 text-xs', md: 'px-2.5 py-1.5 text-sm' } },
    defaultVariants: { size: 'sm' },
  },
);

export interface TooltipProps
  extends
    Omit<ComponentProps<typeof TooltipPrimitive.Content>, 'content'>,
    VariantProps<typeof tooltipVariants> {
  content: ReactNode;
  /** O gatilho: um único elemento focável. */
  children: ReactNode;
}

export function Tooltip({
  content,
  children,
  size,
  className,
  sideOffset,
  ...props
}: TooltipProps) {
  return (
    <TooltipPrimitive.Root>
      <TooltipPrimitive.Trigger asChild>{children}</TooltipPrimitive.Trigger>
      <TooltipPrimitive.Portal>
        <TooltipPrimitive.Content
          sideOffset={sideOffset ?? 6}
          collisionPadding={8}
          className={cn(tooltipVariants({ size }), className)}
          {...props}
        >
          {content}
        </TooltipPrimitive.Content>
      </TooltipPrimitive.Portal>
    </TooltipPrimitive.Root>
  );
}
