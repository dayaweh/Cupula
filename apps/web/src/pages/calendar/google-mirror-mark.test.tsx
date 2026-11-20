import type { AgendaOccurrence } from '@cupula/contracts';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { GoogleMirrorMark, googleMirrorOf } from './google-mirror-mark.tsx';

function feedItem(origin: 'local' | 'google' | undefined): AgendaOccurrence {
  return {
    kind: 'event',
    id: '0199c0de-0000-7000-8000-0000000000aa',
    occurrenceAt: 0,
    title: 'Reunião',
    start: 0,
    end: 3_600_000,
    allDay: false,
    timeZone: 'America/Sao_Paulo',
    palette: 'blue',
    icon: 'calendar-days',
    sourceId: '0199c0de-0000-7000-8000-0000000000bb',
    navigable: true,
    meta: origin === undefined ? {} : { origin },
  };
}

describe('marca de espelhado', () => {
  it('traz a nuvem com o texto e o nome acessível "do Google" (7.4)', () => {
    render(<GoogleMirrorMark origin="google" />);

    const mark = screen.getByRole('img', { name: 'do Google' });
    expect(mark).toHaveTextContent('do Google');
    expect(mark.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(mark).toHaveAccessibleName('do Google');
  });

  it('usa o `meta.origin` do feed como entrada', () => {
    const item = feedItem('google');
    render(<GoogleMirrorMark origin={item.meta.origin} />);

    expect(screen.getByRole('img', { name: 'do Google' })).toBeInTheDocument();
  });

  it('item local, ou sem origem, não ganha marca', () => {
    const { container } = render(
      <>
        <GoogleMirrorMark origin={feedItem('local').meta.origin} />
        <GoogleMirrorMark origin={feedItem(undefined).meta.origin} />
      </>,
    );

    expect(container).toBeEmptyDOMElement();
    expect(screen.queryByRole('img', { name: 'do Google' })).toBeNull();
  });

  it('aceita o rótulo da tela, como no diálogo do evento', () => {
    render(<GoogleMirrorMark origin="google" label="Espelhado do Google" />);

    expect(screen.getByRole('img', { name: 'Espelhado do Google' })).toHaveTextContent(
      'Espelhado do Google',
    );
  });

  it('não repete o texto no leitor de tela', () => {
    render(<GoogleMirrorMark origin="google" />);

    expect(screen.getByRole('img', { name: 'do Google' }).querySelector('bdi')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
  });

  it('só marca evento que veio do Google', () => {
    expect(googleMirrorOf({ origin: 'local', updatedAt: 10 })).toBeNull();
    expect(googleMirrorOf({ origin: 'google', updatedAt: 10 })).toEqual({
      kind: 'event',
      updatedAt: 10,
    });
  });

  it('série espelho: `googleRecurringEventId` preenchido vira `instance` (REV-3-08)', () => {
    const detail = {
      origin: 'google' as const,
      updatedAt: 10,
      googleRecurringEventId: 'serie-1',
      externalUpdatedAt: 20,
    };

    expect(googleMirrorOf(detail)).toEqual({ kind: 'instance', updatedAt: 20 });
  });

  it('evento comum usa a data remota quando existe e a local quando não (7.4)', () => {
    expect(
      googleMirrorOf({
        origin: 'google',
        updatedAt: 10,
        googleRecurringEventId: null,
        externalUpdatedAt: 30,
      }),
    ).toEqual({ kind: 'event', updatedAt: 30 });
    expect(
      googleMirrorOf({
        origin: 'google',
        updatedAt: 10,
        googleRecurringEventId: null,
        externalUpdatedAt: null,
      }),
    ).toEqual({ kind: 'event', updatedAt: 10 });
  });

  it('detalhe sem os campos opcionais do Google continua sendo evento único', () => {
    expect(googleMirrorOf({ origin: 'google', updatedAt: 5 })).toEqual({
      kind: 'event',
      updatedAt: 5,
    });
  });
});
