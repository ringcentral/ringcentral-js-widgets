import moduleStatuses from '../../enums/moduleStatuses';

import getModuleStatusReducer from '.';

const actionTypes = {
  init: 'init',
  initSuccess: 'initSuccess',
  reset: 'reset',
  resetSuccess: 'resetSuccess',
};

describe('getModuleStatusReducer', () => {
  it('should be a function', () => {
    expect(getModuleStatusReducer).toBeInstanceOf(Function);
  });
  it('should return a reducer', () => {
    expect(getModuleStatusReducer({ types: actionTypes })).toBeInstanceOf(
      Function,
    );
  });
  describe('defaultDataReducer', () => {
    const reducer = getModuleStatusReducer(actionTypes);
    it('should have initial state of moduleStatuses.pending', () => {
      expect(reducer(undefined, {})).toBe(moduleStatuses.pending);
    });
    it('should return original state if type is not recognized', () => {
      const originalState = [];
      expect(reducer(originalState, { type: 'foo' })).toBe(originalState);
    });
    it('should return moduleStatuses.initializing on init', () => {
      expect(
        reducer(null, {
          type: actionTypes.init,
        }),
      ).toBe(moduleStatuses.initializing);
    });
    it('should return moduleStatuses.ready on initSuccess', () => {
      expect(
        reducer(null, {
          type: actionTypes.initSuccess,
        }),
      ).toBe(moduleStatuses.ready);
    });
    it('should return moduleStatuses.resetting on reset', () => {
      expect(
        reducer(null, {
          type: actionTypes.reset,
        }),
      ).toBe(moduleStatuses.resetting);
    });
    it('should return moduleStatuses.pending on resetSuccess', () => {
      expect(
        reducer(null, {
          type: actionTypes.resetSuccess,
        }),
      ).toBe(moduleStatuses.pending);
    });
  });
});
