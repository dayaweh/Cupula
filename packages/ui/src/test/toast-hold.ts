const VIEWPORT_SELECTOR = 'ol[tabindex="-1"]';
const OPEN_TOAST_SELECTOR = 'li[data-state="open"]';
const ACTION_SELECTOR = 'button[data-radix-toast-announce-alt]';

export const TOAST_PAUSE_EVENT = 'toast.viewportPause';

export interface ToastDomElement {
  matches(selector: string): boolean;
  querySelector(selector: string): ToastDomElement | null;
  closest(selector: string): ToastDomElement | null;
  dispatchEvent(event: object): boolean;
}

export interface ToastDomDocument {
  body: object;
}

interface ToastMutationRecord {
  addedNodes: ArrayLike<object>;
}

interface ToastObserver {
  observe(target: object, options: { readonly childList: true; readonly subtree: true }): void;
  disconnect(): void;
}

interface ToastDom {
  MutationObserver: new (
    callback: (records: readonly ToastMutationRecord[]) => void,
  ) => ToastObserver;
  CustomEvent: new (type: string) => object;
  document: ToastDomDocument;
}

function dom(): ToastDom {
  return globalThis;
}

function isToastElement(node: object): node is ToastDomElement {
  return typeof (node as { matches?: unknown }).matches === 'function';
}

function hasOpenActionableToast(node: ToastDomElement): boolean {
  if (node.matches(OPEN_TOAST_SELECTOR)) return node.querySelector(ACTION_SELECTOR) !== null;
  return node.querySelector(`${OPEN_TOAST_SELECTOR} ${ACTION_SELECTOR}`) !== null;
}

function viewportOf(node: object): ToastDomElement | null {
  if (!isToastElement(node)) return null;
  if (!hasOpenActionableToast(node)) return null;
  if (node.matches(VIEWPORT_SELECTOR)) return node;
  return node.closest(VIEWPORT_SELECTOR) ?? node.querySelector(VIEWPORT_SELECTOR);
}

export function installToastHold(target: ToastDomDocument = dom().document): () => void {
  const { MutationObserver, CustomEvent } = dom();
  const observer = new MutationObserver((records) => {
    const paused = new Set<ToastDomElement>();
    for (const record of records) {
      for (const node of Array.from(record.addedNodes)) {
        const viewport = viewportOf(node);
        if (viewport === null || paused.has(viewport)) continue;
        paused.add(viewport);
        viewport.dispatchEvent(new CustomEvent(TOAST_PAUSE_EVENT));
      }
    }
  });
  observer.observe(target.body, { childList: true, subtree: true });
  return () => {
    observer.disconnect();
  };
}
