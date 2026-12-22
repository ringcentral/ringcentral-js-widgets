import { RcThemeProvider } from '@ringcentral/juno';
import { render, screen } from '@testing-library/react';
import React from 'react';
import { describe, expect, it } from 'vitest';

import { Box } from './Box';

describe('Box typography', () => {
  it('applies typography to the requested descendant without styling its siblings', () => {
    render(
      <RcThemeProvider>
        <Box typography="body2" classes={{ typography: 'target-text' }}>
          <span className="target-text" data-sign="target">
            Target
          </span>
          <span data-sign="sibling">Sibling</span>
        </Box>
      </RcThemeProvider>,
    );

    expect(getComputedStyle(screen.getByTestId('target')).fontWeight).toBe(
      '700',
    );
    expect(getComputedStyle(screen.getByTestId('sibling')).fontWeight).not.toBe(
      '700',
    );
  });

  it('applies typography to the box when no descendant class is specified', () => {
    render(
      <RcThemeProvider>
        <Box typography="body2" data-sign="box">
          Content
        </Box>
      </RcThemeProvider>,
    );

    expect(getComputedStyle(screen.getByTestId('box')).fontWeight).toBe('700');
  });
});
