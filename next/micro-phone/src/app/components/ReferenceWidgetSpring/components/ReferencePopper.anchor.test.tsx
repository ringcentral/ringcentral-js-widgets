import { render } from '@testing-library/react';
import React from 'react';
import { describe, expect, it, vi } from 'vitest';

import { useReferencePopper } from './ReferencePopper';

const { receiveAnchor } = vi.hoisted(() => ({ receiveAnchor: vi.fn() }));

vi.mock('@ringcentral/spring-ui', async (importOriginal) => {
  const actual = await importOriginal<object>();
  const React = await import('react');
  return {
    ...actual,
    Popper: React.forwardRef(
      (
        {
          anchorEl,
        }: { anchorEl?: HTMLElement | null | (() => HTMLElement | null) },
        _ref,
      ) => {
        receiveAnchor(typeof anchorEl === 'function' ? anchorEl() : anchorEl);
        return null;
      },
    ),
  };
});

describe('reference popper anchor', () => {
  it('uses the default anchor until a custom anchor becomes available', () => {
    const defaultElement = document.createElement('div');
    const customElement = document.createElement('div');
    const custom = vi.fn<() => HTMLElement | null>().mockReturnValue(null);
    const fallback = vi.fn(() => defaultElement);
    const Example = () => {
      const Popper = useReferencePopper({
        filterTerm: '',
        formKey: 'reference',
        allDisplayList: [],
        currentValue: [],
        onItemClick: vi.fn(),
        searchFn: vi.fn(),
        enableSearch: false,
        anchorEl: custom,
      });
      return <Popper open anchorEl={fallback} />;
    };

    const { rerender } = render(<Example />);
    expect(receiveAnchor).toHaveBeenLastCalledWith(defaultElement);
    expect(fallback).toHaveBeenCalledOnce();

    custom.mockReturnValue(customElement);
    rerender(<Example />);
    expect(receiveAnchor).toHaveBeenLastCalledWith(customElement);
    expect(fallback).toHaveBeenCalledOnce();
  });
});
