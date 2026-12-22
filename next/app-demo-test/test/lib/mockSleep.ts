/**
 * doMock `@ringcentral-integration/utils/sleep` to vi.fn
 * @param sleepMock that mock method, default is vi.fn, that can be custom by yourself
 * @returns mock function
 */
export const doMockSleep = (sleepMock = vi.fn(() => Promise.resolve())) => {
  vi.doMock('@ringcentral-integration/utils/src/utils/sleep', () => ({
    __esModule: true,
    sleep: sleepMock,
  }));

  return sleepMock;
};
