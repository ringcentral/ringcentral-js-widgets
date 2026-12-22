import { render, screen } from '@testing-library/react';
import React from 'react';

import { SpringSpinnerOverlay } from './SpringSpinnerOverlay';

const getBackdrop = () =>
  document.querySelector('[data-sign="spinnerOverlayBackdrop"]');

describe('SpringSpinnerOverlay', () => {
  it('renders only children when not loading', () => {
    render(
      <SpringSpinnerOverlay loading={false}>
        <span data-sign="content" />
      </SpringSpinnerOverlay>,
    );

    expect(screen.getByTestId('content')).toBeInTheDocument();
    expect(screen.queryByTestId('spinnerOverlay')).not.toBeInTheDocument();
  });

  it('renders the default gray backdrop when loading', () => {
    render(<SpringSpinnerOverlay loading />);

    expect(getBackdrop()).toHaveClass('bg-neutral-b3/40');
  });

  it('replaces the backdrop color with backdropClassName', () => {
    render(
      <SpringSpinnerOverlay loading backdropClassName="bg-neutral-base/40" />,
    );

    expect(getBackdrop()).toHaveClass('bg-neutral-base/40');
    expect(getBackdrop()).not.toHaveClass('bg-neutral-b3/40');
  });

  it('renders no backdrop and lets clicks through when backdrop is false', () => {
    render(<SpringSpinnerOverlay loading backdrop={false} />);

    expect(getBackdrop()).toBeNull();
    expect(screen.getByTestId('spinnerOverlay')).toHaveClass(
      'pointer-events-none',
    );
  });

  it('covers only the positioned ancestor when className is absolute', () => {
    render(<SpringSpinnerOverlay loading className="absolute" />);

    const overlay = screen.getByTestId('spinnerOverlay');
    expect(overlay).toHaveClass('absolute');
    expect(overlay).not.toHaveClass('fixed');
  });

  it('unmounts children while loading when keepMounted is false', () => {
    render(
      <SpringSpinnerOverlay loading keepMounted={false}>
        <span data-sign="content" />
      </SpringSpinnerOverlay>,
    );

    expect(screen.queryByTestId('content')).not.toBeInTheDocument();
  });
});
