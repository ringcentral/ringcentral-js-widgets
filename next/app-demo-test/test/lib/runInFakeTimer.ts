/**
 * @param func the function need to run in jest fake timer
 */
export const runInFakeTimer = async (func: () => any) => {
  vi.useFakeTimers();
  await func();
  vi.useRealTimers();
};
