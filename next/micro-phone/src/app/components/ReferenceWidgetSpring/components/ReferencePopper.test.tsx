import { referencePopperMiddlewares } from './ReferencePopper';

describe('referencePopperMiddlewares', () => {
  const createStyle = () => {
    const style = {} as Record<string, string> & {
      setProperty: (property: string, value: string) => void;
    };
    style.setProperty = (property, value) => {
      style[property] = value;
    };
    return style;
  };

  const getSizeApply = () => {
    const sizeMiddleware = referencePopperMiddlewares.find(
      (middleware) => middleware.name === 'size',
    ) as any;
    // floating-ui wraps the passed options as [options, derivation]
    const options = Array.isArray(sizeMiddleware.options)
      ? sizeMiddleware.options[0]
      : sizeMiddleware.options;
    return options.apply;
  };

  it('limits the popper size when space is available', () => {
    const floating = { style: createStyle() };

    getSizeApply()({
      availableWidth: 320,
      availableHeight: 240,
      elements: { floating },
    });

    expect(floating.style['--max-width']).toBe('320px');
    expect(floating.style['--max-height']).toBe('240px');
    expect(floating.style.maxWidth).toBe('var(--max-width)');
    expect(floating.style.maxHeight).toBe('var(--max-height)');
  });

  it('keeps the popper uncollapsed when jsdom reports zero space', () => {
    const floating = { style: createStyle() };

    getSizeApply()({
      availableWidth: 0,
      availableHeight: 0,
      elements: { floating },
    });

    expect(floating.style.maxWidth).toBeUndefined();
    expect(floating.style.maxHeight).toBeUndefined();
  });
});
