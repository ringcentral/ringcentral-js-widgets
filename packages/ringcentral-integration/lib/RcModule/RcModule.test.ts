import { ObjectMap } from '@ringcentral-integration/core/lib/ObjectMap';
import { combineReducers, createStore } from 'redux';
import { v4 } from 'uuid';

import RcModule from '.';

describe('RcModule', () => {
  it('should be a constructor function', () => {
    expect(RcModule).toBeInstanceOf(Function);
  });
  it('should return a RcModule instance', () => {
    const module = new RcModule();
    expect(module).toBeInstanceOf(RcModule);
  });

  describe('constructor parameters', () => {
    describe('getState', () => {
      it('should be a function', () => {
        expect(
          () =>
            new RcModule({
              getState: {},
            }),
        ).toThrow('The `getState` options property must be of type function');
      });
    });
  });
  describe('prefix', () => {
    it('should be null-like or string', () => {
      const prefixes = [{}, 3, true, []];
      prefixes.forEach((p) => {
        expect(
          () =>
            new RcModule({
              prefix: p,
            }),
        ).toThrow(
          'The `prefix` options property must be null, undefined, or a string',
        );
      });
      expect(
        () =>
          new RcModule({
            prefix: 'string',
          }),
      ).not.toThrow();
    });
  });
  describe('actionType', () => {
    it('should be put to `actionTypes` instance property if present', () => {
      const actionTypes = ObjectMap.fromKeys(['actionTypeA', 'actionTypeB']);
      const module = new RcModule({
        actionTypes,
      });
      expect(module.actionTypes).toEqual(actionTypes);
    });
  });
  describe('RcModule instance', () => {
    describe('RcModule instance properties', () => {
      describe('actionTypes', () => {
        it('should be undefined if not set in options', () => {
          const module = new RcModule();
          expect(module.actionTypes).toBeNull();
        });
        it('should should be prefixed if prefix is set', () => {
          const prefix = v4();
          const actionTypes = ObjectMap.fromKeys(['action1', 'action2']);
          const module = new RcModule({
            prefix,
            actionTypes,
          });
          expect(module.actionTypes).toEqual(
            ObjectMap.prefixValues(actionTypes, prefix),
          );
        });
      });
      describe('reducer', () => {
        it('should have a default reducer', () => {
          const module = new RcModule();
          expect(module.reducer).toBeInstanceOf(Function);
        });
        describe('default reducer', () => {
          it('should return null as initial state', () => {
            const module = new RcModule();
            module.setStore(createStore(module.reducer));
            expect(module.state).toBe(null);
          });
          it('should ignore unknown actionTypes', () => {
            const module = new RcModule();
            module.setStore(createStore(module.reducer));
            module.store.dispatch({
              type: 'test',
            });
            expect(module.state).toBe(null);
          });
        });
      });
      describe('store', () => {
        it('should throw error if trying to access before setStore', () => {
          const module = new RcModule();
          expect(() => module.store).toThrow();
        });
        it('should return a store object after setStore', () => {
          const module = new RcModule();
          module.setStore(createStore(module.reducer));
          expect(module.store).toBeDefined();
          expect(module.store.dispatch).toBeInstanceOf(Function);
          expect(module.store.getState).toBeInstanceOf(Function);
        });
      });
      describe('state', () => {
        const REDUCER = Symbol('reducer');
        class Test extends RcModule {
          constructor(options) {
            super(options);
            this[REDUCER] = (state, action) => {
              if (!state) return { value: 0 };
              if (!action) return state;
              switch (action) {
                default:
                  return {
                    value: state.value + 1,
                  };
              }
            };
          }

          get reducer() {
            return this[REDUCER];
          }
        }
        it('should return initial state after setStore with store', () => {
          const module = new Test();
          module.setStore(createStore(module.reducer));
          expect(module.state).toEqual({
            value: 0,
          });
        });
        it('should return new state after action has been dispatched', () => {
          const module = new Test();
          module.setStore(createStore(module.reducer));
          expect(module.state).toEqual({
            value: 0,
          });
          module.store.dispatch({ type: 'inc' });
          expect(module.state).toEqual({
            value: 1,
          });
        });
      });
      describe('prefix', () => {
        it('should be undefined if not defined in options', () => {
          const module = new RcModule();
          expect(module.prefix).toBeUndefined();
        });
        it('should return prefix string if defined in options', () => {
          const prefix = v4();
          const module = new RcModule({
            prefix,
          });
          expect(module.prefix).toBe(prefix);
        });
      });
      describe('modulePath', () => {
        const REDUCER = Symbol('reducer');
        class RootModule extends RcModule {
          constructor(options) {
            super(options);
            this.addModule(
              'subModule',
              new RcModule({
                ...options,
                getState: () => this.state.sub,
              }),
            );
            this[REDUCER] = combineReducers({
              sub: this.subModule.reducer,
            });
          }

          get reducer() {
            return this[REDUCER];
          }
        }
        const module = new RootModule();
        it('should be `root` for root modules', () => {
          expect(module.modulePath).toBe('root');
        });
        it('should return `.` delimited module structure path', () => {
          expect(module.subModule.modulePath).toBe('root.subModule');
        });
      });
    });
  });
  describe('RcModule instance methods', () => {
    describe('setStore', () => {
      it('should be a function', () => {
        const module = new RcModule();
        expect(module.setStore).toBeInstanceOf(Function);
      });
      it('should accept a store object', () => {
        const module = new RcModule();
        expect(() => module.setStore()).toThrow(
          'setStore must accept a store object',
        );
        const store = createStore(module.reducer);
        expect(() => module.setStore(store)).not.toThrow();
      });
      it('should only be called on root module', () => {
        class TestModule extends RcModule {
          constructor(...args) {
            super(...args);
            this.addModule('sub', new RcModule());
          }
        }
        const test = new TestModule();
        const store = createStore(test.reducer);
        expect(() => test.sub.setStore(store)).toThrow(
          'setStore should only be called on root module',
        );
      });
      it('should set store to the subModules as well', () => {
        class TestModule extends RcModule {
          constructor(...args) {
            super(...args);
            this.addModule('sub', new RcModule());
          }

          hello() {
            console.log('check');
          }
        }
        const test = new TestModule();
        const store = createStore(test.reducer);
        test.setStore(store);
        expect(test.sub.store).toBe(store);
      });
      it('should trigger initialize function if exists', () => {
        class TestModule extends RcModule {
          constructor(...args) {
            super(...args);
            this.addModule('sub', new RcModule());
          }

          hello() {
            console.log('check');
          }
        }
        const test = new TestModule();

        let rootInit = false;
        let subInit = false;
        test.initialize = () => {
          rootInit = true;
        };
        test.sub.initialize = () => {
          subInit = true;
        };

        const store = createStore(test.reducer);
        test.setStore(store);

        expect(rootInit).toBe(true);
        expect(subInit).toBe(true);
      });
      it('should only be called once', () => {
        const module = new RcModule();
        const store = createStore(module.reducer);
        module.setStore(store);
        expect(() => module.setStore(store)).toThrow(
          'setStore should only be called once',
        );
      });
    });
    describe('addModule', () => {
      it('should be a function', () => {
        const module = new RcModule();
        expect(module.addModule).toBeInstanceOf(Function);
      });

      it('should throw if property of the same name exists', () => {
        const module = new RcModule();
        const foo = {};
        const bar = {};
        let isFooAdded = false;
        expect(() => {
          module.addModule('sub', foo);
          isFooAdded = true;
          module.addModule('sub', bar);
        }).toThrow();
        expect(isFooAdded).toBe(true);
      });

      it('should set modulePath for the subModule', () => {
        const module = new RcModule();
        const subModule = new RcModule();
        module.addModule('sub', subModule);
        expect(module.modulePath).toBe('root');
        expect(subModule.modulePath).toBe('root.sub');
      });
      it('subModule path should only be set once', () => {
        const module = new RcModule();
        const subModule = new RcModule();
        module.addModule('sub', subModule);
        expect(module.modulePath).toBe('root');
        expect(subModule.modulePath).toBe('root.sub');
        module.addModule('sub2', subModule);
        expect(module.sub2).toBe(subModule);
        expect(module.sub2.modulePath).toBe('root.sub');
      });
    });
  });
});
