import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { DEMO_NOTICE_TEXT, DemoNotice } from './demo-notice.tsx';

describe('aviso da demonstração', () => {
  it('é uma região nomeada com o texto completo', () => {
    render(<DemoNotice />);

    const notice = screen.getByRole('region', { name: 'Aviso de demonstração' });
    expect(notice).toHaveTextContent(DEMO_NOTICE_TEXT);
  });
});
