import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PersonAvatar } from './person-avatar.tsx';

describe('avatar da pessoa', () => {
  it('usa a foto quando existe', () => {
    const view = render(<PersonAvatar name="Helena Prado" photoFileId="file-1" />);

    const image = view.container.querySelector('img');
    expect(image).not.toBeNull();
    expect(image).toHaveAttribute('src', '/api/v1/files/file-1');
    expect(image).toHaveAttribute('alt', 'Helena Prado');
  });

  it('mostra as iniciais quando não há foto', () => {
    const view = render(<PersonAvatar name="Helena Prado" photoFileId={null} />);

    expect(view.container.querySelector('img')).toBeNull();
    expect(screen.getByText('HP')).toBeVisible();
    expect(screen.getByText('HP')).toHaveAttribute('aria-hidden', 'true');
    expect(screen.getByRole('img', { name: 'Helena Prado' })).toBeVisible();
  });

  it('usa duas letras do nome, sem emoji', () => {
    render(<PersonAvatar name="Tomás Alves" photoFileId={null} />);
    expect(screen.getByText('TA')).toBeVisible();
  });
});
