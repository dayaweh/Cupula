import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { I18nProvider, useLocale, useT } from './react.tsx';

function Probe() {
  const t = useT();
  return (
    <p>
      {useLocale()}: {t('nav.areas.calendar')}
    </p>
  );
}

describe('useT', () => {
  it('traduz dentro do provider', () => {
    render(
      <I18nProvider>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText('pt-BR: Calendário')).toBeInTheDocument();
  });

  it('funciona sem provider, no idioma padrão', () => {
    render(<Probe />);
    expect(screen.getByText('pt-BR: Calendário')).toBeInTheDocument();
  });
});
