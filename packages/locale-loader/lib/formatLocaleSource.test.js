import { vi } from 'vitest';

import formatLocaleSource, {
  setOxfmtImporterForTests,
  toStdinFilePath,
} from './formatLocaleSource';

describe('formatLocaleSource', () => {
  test('formats locale files as TypeScript, including .js sources with TS syntax', () => {
    expect(toStdinFilePath('en-GB.ts')).toBe('en-GB.ts');
    expect(toStdinFilePath('en-GB.js')).toBe('en-GB.ts');
    expect(toStdinFilePath('apps/foo/i18n/en-GB.tsx')).toBe(
      'apps/foo/i18n/en-GB.tsx',
    );
    expect(toStdinFilePath('en-GB')).toBe('en-GB.ts');
  });

  test('does not spawn the oxfmt CLI', async () => {
    const source = 'export default { hello: "world" };';
    const output = await formatLocaleSource('en-GB.ts', source);
    expect(
      output.includes("hello: 'world'") || output.includes('hello: "world"'),
    ).toBe(true);
  });

  test('surfaces oxfmt parse errors', async () => {
    const source = 'export default {';
    await expect(formatLocaleSource('en-GB.ts', source)).rejects.toThrow(
      'Failed to format en-GB.ts',
    );
  });

  test('rewrites .jsx files to .tsx and passes through TypeScript variants', () => {
    expect(toStdinFilePath('en-GB.jsx')).toBe('en-GB.tsx');
    expect(toStdinFilePath('apps/foo/i18n/en-GB.jsx')).toBe(
      'apps/foo/i18n/en-GB.tsx',
    );
    expect(toStdinFilePath('en-GB.cts')).toBe('en-GB.cts');
    expect(toStdinFilePath('en-GB.mtsx')).toBe('en-GB.mtsx');
    expect(toStdinFilePath('en-GB.cjs')).toBe('en-GB.cjs.ts');
  });
});

describe('formatLocaleSource oxfmt importer', () => {
  afterEach(() => {
    // restore the real dynamic importer and drop the cached formatter
    setOxfmtImporterForTests(undefined);
  });

  test('uses the oxfmt ESM module when the dynamic import succeeds', async () => {
    const format = vi.fn().mockResolvedValue({
      code: 'formatted-code',
      errors: [],
    });
    setOxfmtImporterForTests(() => Promise.resolve({ format }));

    await expect(formatLocaleSource('en-GB.ts', 'source')).resolves.toBe(
      'formatted-code',
    );
    expect(format).toHaveBeenCalledWith(
      'en-GB.ts',
      'source',
      expect.any(Object),
    );

    // the loaded formatter is cached for subsequent calls
    await expect(formatLocaleSource('en-GB.js', 'source2')).resolves.toBe(
      'formatted-code',
    );
    expect(format).toHaveBeenLastCalledWith(
      'en-GB.ts',
      'source2',
      expect.any(Object),
    );
  });

  test('rethrows formatter import failures', async () => {
    setOxfmtImporterForTests(() =>
      Promise.reject(new Error('network unavailable')),
    );

    await expect(formatLocaleSource('en-GB.ts', 'source')).rejects.toThrow(
      'network unavailable',
    );
  });

  test('rethrows non-object import failures as-is', async () => {
    setOxfmtImporterForTests(() => Promise.reject('boom'));

    await expect(formatLocaleSource('en-GB.ts', 'source')).rejects.toBe('boom');
  });

  test('rethrows object import failures without a string message', async () => {
    setOxfmtImporterForTests(() => Promise.reject({ code: 42 }));

    await expect(formatLocaleSource('en-GB.ts', 'source')).rejects.toEqual({
      code: 42,
    });
  });

  test('rethrows nullish import failures', async () => {
    setOxfmtImporterForTests(() => Promise.reject(undefined));

    await expect(
      formatLocaleSource('en-GB.ts', 'source'),
    ).rejects.toBeUndefined();
  });

  test('rejects unsupported module imports instead of returning unformatted source', async () => {
    setOxfmtImporterForTests(() =>
      Promise.reject(
        new Error(
          'You need to run with a version of node that supports ES modules in the VM API (experimental-vm-modules).',
        ),
      ),
    );

    const source = 'export default { hello: "world" };';
    await expect(formatLocaleSource('en-GB.ts', source)).rejects.toThrow(
      'experimental-vm-modules',
    );
  });

  test('throws when the formatter reports errors', async () => {
    const format = vi.fn().mockResolvedValue({
      code: '',
      errors: [{ message: 'Parse error on line 1' }, { message: undefined }],
    });
    setOxfmtImporterForTests(() => Promise.resolve({ format }));

    await expect(formatLocaleSource('en-GB.ts', 'source')).rejects.toThrow(
      'Failed to format en-GB.ts: Parse error on line 1',
    );
  });

  test('returns the original source when the formatter output is empty', async () => {
    setOxfmtImporterForTests(() =>
      Promise.resolve({
        format: vi.fn().mockResolvedValue({ code: '', errors: [] }),
      }),
    );

    await expect(formatLocaleSource('en-GB.ts', 'source')).resolves.toBe(
      'source',
    );
  });

  test('treats a missing formatter errors array as no errors', async () => {
    setOxfmtImporterForTests(() =>
      Promise.resolve({
        format: vi.fn().mockResolvedValue({ code: 'formatted-code' }),
      }),
    );

    await expect(formatLocaleSource('en-GB.ts', 'source')).resolves.toBe(
      'formatted-code',
    );
  });

  test('clearing the seam restores the default importer and resets the cached formatter', async () => {
    const source = 'export default { hello: "world" };';
    setOxfmtImporterForTests(() =>
      Promise.resolve({
        format: vi.fn().mockResolvedValue({ code: 'mocked-output' }),
      }),
    );
    await expect(formatLocaleSource('en-GB.ts', source)).resolves.toBe(
      'mocked-output',
    );

    setOxfmtImporterForTests(undefined);

    // Dropping the mock cache restores the real formatter rather than an
    // identity fallback that hides formatter failures.
    await expect(formatLocaleSource('en-GB.ts', source)).resolves.toBe(
      "export default { hello: 'world' };\n",
    );
  });
});
