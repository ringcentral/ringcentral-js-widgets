import { UNAVAILABLE_MARKER_V2 } from '../../lib/logger/piiV2';
import { safeStringify } from '../../lib/logger/safeStringify';

describe('safeStringify', () => {
  it('retries array items with the replacer and marks only failed items', () => {
    const result = safeStringify(
      [{ status: 'ready' }, BigInt(1), 'next'],
      (key, value) => (key === 'status' ? 'replaced' : value),
    );

    expect(JSON.parse(result)).toEqual([
      { status: 'replaced' },
      UNAVAILABLE_MARKER_V2,
      'next',
    ]);
  });

  it('returns the unavailable marker when a non-array value cannot be serialized', () => {
    expect(safeStringify({ value: BigInt(1) })).toBe(
      JSON.stringify(UNAVAILABLE_MARKER_V2),
    );
  });
});
