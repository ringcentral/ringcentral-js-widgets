import { vi } from 'vitest';

vi.mock('@ringcentral/juno/components/Virtuoso', async (importOriginal) => {
  const actual = await importOriginal<any>();
  const { Virtuoso } = actual;
  const { VirtuosoMock } = await import('./mock-virtuoso');
  const React = await import('react');

  return {
    __esModule: true,
    ...actual,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    Virtuoso: React.forwardRef((props: any, ref) => {
      return <VirtuosoMock Virtuoso={Virtuoso} {...props} ref={ref} />;
    }),
  };
});

// spring-ui not clone react-virtuoso any more, jupiter use patched react-virtuoso, so we can mock that directly
vi.mock('react-virtuoso', async (importOriginal) => {
  const React = await import('react');
  const { VirtuosoMock } = await import('./mock-virtuoso');
  const reactVirtuoso = await importOriginal<any>();

  return {
    __esModule: true,
    ...reactVirtuoso,
    Virtuoso: React.forwardRef((props, ref) => (
      <VirtuosoMock {...props} ref={ref} />
    )),
  };
});
