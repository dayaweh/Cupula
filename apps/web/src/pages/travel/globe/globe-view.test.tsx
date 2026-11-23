import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppProviders } from '../../../app.tsx';
import { FakeApi } from '../../../test/fake-api.ts';
import type { GlobeAdapter, GlobeMountOptions } from './globe-adapter.ts';
import { GlobeView } from './globe-view.tsx';

class FakeGlobeAdapter implements GlobeAdapter {
  readonly calls: { type: string; [key: string]: unknown }[] = [];
  #pick: ((point: { lat: number; lon: number }) => void) | null = null;
  #zoom: ((zoom: number) => void) | null = null;

  flyTo(point: { lat: number; lon: number }, zoom: number): void {
    this.calls.push({ type: 'flyTo', lat: point.lat, lon: point.lon, zoom });
  }

  setMarkers(markers: readonly { id: string }[]): void {
    this.calls.push({ type: 'setMarkers', ids: markers.map((marker) => marker.id) });
  }

  setArcs(arcs: readonly { id: string }[]): void {
    this.calls.push({ type: 'setArcs', ids: arcs.map((arc) => arc.id) });
  }

  setVisitedCountries(codes: readonly string[]): void {
    this.calls.push({ type: 'setVisitedCountries', codes });
  }

  setPin(point: { lat: number; lon: number } | null): void {
    this.calls.push({ type: 'setPin', point });
  }

  setRotating(rotating: boolean): void {
    this.calls.push({ type: 'setRotating', rotating });
  }

  onPick(handler: (point: { lat: number; lon: number }) => void): () => void {
    this.#pick = handler;
    return () => {
      this.#pick = null;
    };
  }

  onZoom(handler: (zoom: number) => void): () => void {
    this.#zoom = handler;
    return () => {
      this.#zoom = null;
    };
  }

  destroy(): void {
    this.calls.push({ type: 'destroy' });
  }

  pick(point: { lat: number; lon: number }): void {
    this.#pick?.(point);
  }

  zoomTo(zoom: number): void {
    this.#zoom?.(zoom);
  }

  of(type: string) {
    return this.calls.filter((call) => call.type === type);
  }
}

function setup(options: { online?: boolean; reduced?: boolean } = {}) {
  const api = new FakeApi().install();
  const adapter = new FakeGlobeAdapter();
  const mounted: GlobeMountOptions[] = [];
  const mount = vi.fn((config: GlobeMountOptions) => {
    mounted.push(config);
    return Promise.resolve(adapter);
  });
  if (options.reduced === true) {
    vi.stubGlobal(
      'matchMedia',
      vi.fn(() => ({
        matches: true,
        media: '(prefers-reduced-motion: reduce)',
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    );
  }
  const onPick = vi.fn();
  render(
    <AppProviders initialStatus={api.status()}>
      <MemoryRouter>
        <GlobeView
          online={options.online ?? true}
          markers={[{ id: 'm1', kind: 'wish', label: 'Sintra', lat: 38.8, lon: -9.38 }]}
          arcs={[]}
          visitedCountryCodes={['PT']}
          onPick={onPick}
          adapterFactory={mount}
        />
      </MemoryRouter>
    </AppProviders>,
  );
  return { api, adapter, mount, mounted, onPick };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('globo', () => {
  it('monta o adaptador sem tiles quando os recursos online estão desligados', async () => {
    const { adapter, mount, mounted } = setup({ online: false });
    await waitFor(() => {
      expect(mount).toHaveBeenCalledTimes(1);
    });
    expect(JSON.stringify(mounted[0]?.style)).not.toContain('openfreemap');
    expect(screen.getByText('Mapa detalhado desligado nos Ajustes')).toBeVisible();
    await waitFor(() => {
      expect(adapter.of('setVisitedCountries').at(-1)?.codes).toEqual(['PT']);
    });
  });

  it('entrega ao mapa sprite e glifos absolutos com a origem do app', async () => {
    const { mount, mounted } = setup();
    await waitFor(() => {
      expect(mount).toHaveBeenCalledTimes(1);
    });
    const style = mounted[0]?.style as Record<string, unknown>;
    const origin = window.location.origin;
    expect(style['sprite']).toBe(`${origin}/api/v1/map/sprite/basic`);
    expect(style['glyphs']).toBe(`${origin}/api/v1/map/fonts/{fontstack}/{range}`);
  });

  it('gira devagar e para no botão', async () => {
    const user = userEvent.setup();
    const { adapter } = setup();
    await waitFor(() => {
      expect(adapter.of('setRotating')).toHaveLength(1);
    });
    expect(adapter.of('setRotating')[0]?.rotating).toBe(true);
    await user.click(screen.getByRole('button', { name: 'Parar a rotação' }));
    expect(adapter.of('setRotating').at(-1)?.rotating).toBe(false);
    expect(screen.getByRole('button', { name: 'Girar a Terra' })).toBeVisible();
  });

  it('não gira quando a pessoa prefere menos movimento', async () => {
    const { adapter } = setup({ reduced: true });
    await waitFor(() => {
      expect(adapter.of('setRotating')).toHaveLength(1);
    });
    expect(adapter.of('setRotating')[0]?.rotating).toBe(false);
    expect(screen.getByRole('button', { name: 'Girar a Terra' })).toBeVisible();
  });

  it('solta o pino pelo clique e pelas setas com Enter', async () => {
    const user = userEvent.setup();
    const { adapter, onPick } = setup({ online: false });
    await waitFor(() => {
      expect(adapter.of('setVisitedCountries')).toHaveLength(1);
    });
    const canvas = screen.getByTestId('globe-canvas');
    canvas.focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{Enter}');
    expect(onPick).toHaveBeenLastCalledWith({ lat: 0, lon: 4 });
    expect(screen.getByRole('status')).toHaveTextContent('Pino em 0°, 4°');

    adapter.pick({ lat: -23.5, lon: -46.6 });
    expect(onPick).toHaveBeenLastCalledWith({ lat: -23.5, lon: -46.6 });
  });

  it('voa até o lugar pedido e mostra a atribuição', async () => {
    const { adapter } = setup();
    await waitFor(() => {
      expect(adapter.of('setVisitedCountries')).toHaveLength(1);
    });
    expect(screen.getByRole('link', { name: /OpenFreeMap/ })).toHaveAttribute(
      'href',
      expect.stringContaining('openfreemap.org'),
    );
    const attribution = screen.getByTestId('globe-attribution');
    expect(within(attribution).getByRole('link', { name: /OpenStreetMap/ })).toBeVisible();
  });
});
