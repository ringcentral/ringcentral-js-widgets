/** Clean timers created during one test, including cached native Node setters. */
export function createVitestTimerHandler(): {
  start(): void;
  clear(): void;
};
