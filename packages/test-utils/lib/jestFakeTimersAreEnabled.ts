/**
 * get enabled state of using `jest.useFakeTimers()`
 *
 * @link https://github.com/testing-library/dom-testing-library/blob/30bd61453645d29fc9419854ac18e739d0066c2f/src/helpers.js#L5
 */
// Jest injects this lexical binding. Declare its presence without loading Jest
// globals into projects that compile with native Vitest types.
declare const jest: object | null | undefined;

export function jestFakeTimersAreEnabled() {
  /* istanbul ignore else */
  if (typeof jest !== 'undefined' && jest !== null) {
    return (
      // legacy timers
      (setTimeout as typeof setTimeout & { _isMockFunction?: boolean })
        ._isMockFunction === true ||
      // modern timers
      Object.prototype.hasOwnProperty.call(setTimeout, 'clock')
    );
  }
  // istanbul ignore next
  return false;
}
