import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  TOAST_PAUSE_EVENT,
  installToastHold,
} from '../../../../packages/ui/src/test/toast-hold.ts';

let doc: Document;

function viewport(): HTMLElement {
  const element = doc.createElement('ol');
  element.tabIndex = -1;
  doc.body.append(element);
  return element;
}

function toast(state: string, withAction = true): HTMLElement {
  const element = doc.createElement('li');
  element.dataset['state'] = state;
  if (withAction) {
    const button = doc.createElement('button');
    button.setAttribute('data-radix-toast-announce-alt', 'Desfazer o movimento');
    button.textContent = 'Desfazer';
    element.append(button);
  }
  return element;
}

function pausesOn(element: HTMLElement): string[] {
  const events: string[] = [];
  element.addEventListener(TOAST_PAUSE_EVENT, () => {
    events.push(TOAST_PAUSE_EVENT);
  });
  return events;
}

async function flush(): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, 0));
}

describe('segurar o aviso aberto no teste', () => {
  let stop: () => void;

  beforeEach(() => {
    doc = document.implementation.createHTMLDocument('teste');
    stop = installToastHold(doc);
  });

  afterEach(() => {
    stop();
  });

  it('pausa o aviso assim que ele entra aberto no DOM', async () => {
    const element = viewport();
    const events = pausesOn(element);
    element.append(toast('open'));
    await flush();
    expect(events).toEqual([TOAST_PAUSE_EVENT]);
  });

  it('pausa uma vez só quando o aviso inteiro entra de uma vez', async () => {
    const element = viewport();
    const events = pausesOn(element);
    const wrapper = doc.createElement('div');
    wrapper.append(element);
    element.append(toast('open'));
    doc.body.append(wrapper);
    await flush();
    expect(events).toEqual([TOAST_PAUSE_EVENT]);
  });

  it('não pausa um item que não é aviso', async () => {
    const element = viewport();
    const events = pausesOn(element);
    const item = doc.createElement('li');
    item.textContent = 'outra coisa';
    element.append(item);
    await flush();
    expect(events).toEqual([]);
  });

  it('não pausa um aviso já fechado', async () => {
    const element = viewport();
    const events = pausesOn(element);
    element.append(toast('closed'));
    await flush();
    expect(events).toEqual([]);
  });

  it('não pausa um aviso sem ação de desfazer', async () => {
    const element = viewport();
    const events = pausesOn(element);
    element.append(toast('open', false));
    await flush();
    expect(events).toEqual([]);
  });

  it('ignora o botão de fechar do aviso, que não é ação', async () => {
    const element = viewport();
    const events = pausesOn(element);
    const item = toast('open', false);
    const close = doc.createElement('button');
    close.setAttribute('aria-label', 'Fechar');
    item.append(close);
    element.append(item);
    await flush();
    expect(events).toEqual([]);
  });

  it('para de observar quando desinstala', async () => {
    const element = viewport();
    const events = pausesOn(element);
    stop();
    element.append(toast('open'));
    await flush();
    expect(events).toEqual([]);
  });
});
