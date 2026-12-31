import { NumberValidate } from './NumberValidate';

function createNumberValidate(
  allContacts: Array<{ extensionNumber?: string }>,
  isMultipleSiteEnabled = false,
  siteCode?: string,
  data: Array<{ extensionNumber?: string }> | null = allContacts,
) {
  const dependency = {} as never;

  return new NumberValidate(
    dependency,
    dependency,
    dependency,
    dependency,
    dependency,
    { allContacts, data, ready: true } as never,
    dependency,
    { create: () => ({}) } as never,
    {
      isMultipleSiteEnabled,
      site: siteCode ? { code: siteCode } : undefined,
    } as never,
  );
}

describe('NumberValidate extension lookup', () => {
  it('finds configured extensions without applying the max-length heuristic', () => {
    const numberValidate = createNumberValidate([
      { extensionNumber: '131166' },
    ]);

    expect(numberValidate.getAvailableExtension('131166')).toBe('131166');
  });

  it('indexes the short form of a same-site extension', () => {
    const numberValidate = createNumberValidate(
      [{ extensionNumber: '210022' }],
      true,
      '21',
    );

    expect(numberValidate.getAvailableExtension('22')).toBe('210022');
  });

  it('recognizes extensions from raw data even when filtered out for dialing', () => {
    const numberValidate = createNumberValidate([], false, undefined, [
      { extensionNumber: '131166' },
    ]);

    expect(numberValidate.isKnownExtension('131166')).toBe(true);
    expect(numberValidate.isAvailableExtension('131166')).toBe(false);
  });

  it('recognizes same-site aliases from raw data', () => {
    const numberValidate = createNumberValidate([], true, '21', [
      { extensionNumber: '210002' },
    ]);

    expect(numberValidate.isKnownExtension('2')).toBe(true);
  });

  it('ignores extensions excluded from the filtered contact collection', () => {
    const numberValidate = createNumberValidate([], false, undefined, [
      { extensionNumber: '131166' },
    ]);

    expect(numberValidate.getAvailableExtension('131166')).toBeNull();
  });

  it('keeps the extension list unavailable when the source has no data', () => {
    const numberValidate = createNumberValidate([], false, undefined, null);

    expect(numberValidate.isExtensionListReady).toBe(false);
    expect(numberValidate.getAvailableExtension('102')).toBeNull();
  });

  it('does not require extension info when contacts are loaded', () => {
    const numberValidate = createNumberValidate([{ extensionNumber: '102' }]);
    (numberValidate as any)._extensionInfo = null;

    expect(numberValidate.isExtensionListReady).toBe(true);
    expect(numberValidate.getAvailableExtension('102')).toBe('102');
  });
});
