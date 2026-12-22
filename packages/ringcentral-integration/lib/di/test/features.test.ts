import { Injector, Library, Module, ModuleFactory } from '..';
import RcModule from '../../RcModule';

describe('Dependency Injection Features', () => {
  beforeEach(() => {
    Injector.reset();
  });

  it('should support spreadValues in ModuleFactory', () => {
    @Module()
    class MessageStore {}
    @Module({
      deps: [
        'MessageStore',
        'ExistingOptions',
        { dep: 'RecentMessageOptions', optional: true },
      ],
    })
    class RecentMessage {
      constructor({ enabled = false, existingOptions, recentMessageOptions }) {
        this.enabled = enabled;
        this.existingOptions = existingOptions;
        this.recentMessageOptions = recentMessageOptions;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'MessageStore', useClass: MessageStore },
        { provide: 'RecentMessage', useClass: RecentMessage },
        {
          provide: 'RecentMessageOptions',
          useValue: { enabled: true },
          spread: true,
        },
        { provide: 'ExistingOptions', useExisting: 'RecentMessageOptions' },
      ],
    })
    class Root {
      constructor({ messageStore, recentMessage }) {
        this.messageStore = messageStore;
        this.recentMessage = recentMessage;
      }
    }
    const instance = Injector.bootstrap(Root);
    expect(instance.recentMessage).toBeInstanceOf(RecentMessage);
    expect(instance.recentMessage.enabled).toBe(true);
    expect(instance.recentMessage.existingOptions).toBe(
      instance.recentMessage.recentMessageOptions,
    );
  });

  it('should support spread flag in FactoryProvider', () => {
    @Module({
      deps: ['Config'],
    })
    class Test {
      constructor({ value, config }) {
        this.value = value;
        this.config = config;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'BasicConfig', useValue: { value: 'value' }, spread: true },
        {
          provide: 'DefaultConfig',
          useFactory: ({ value }) => ({ value }),
          deps: ['BasicConfig'],
        },
      ],
    })
    class BaseClass {}

    @ModuleFactory({
      providers: [
        { provide: 'Test', useClass: Test },
        {
          provide: 'Config',
          useFactory: ({ defaultConfig }) => ({
            value: defaultConfig.value,
            config: 'config',
          }),
          deps: ['DefaultConfig'],
          spread: true,
        },
      ],
    })
    class ChildClass extends BaseClass {
      constructor({ test }) {
        super();
        this.test = test;
      }
    }

    const child = Injector.bootstrap(ChildClass);
    expect(child.test).toBeInstanceOf(Test);
    expect(child.test.value).toBe('value');
    expect(child.test.config).toBe('config');
  });

  it('should inject modules', () => {
    @Module()
    class MessageStore {}
    @Module({
      deps: ['MessageStore'],
    })
    class RecentMessage {}

    @ModuleFactory({
      providers: [
        { provide: 'MessageStore', useClass: MessageStore },
        { provide: 'RecentMessage', useClass: RecentMessage },
      ],
    })
    class Root extends RcModule {}
    const instance = Injector.bootstrap(Root);
    expect(instance.messageStore).toBeInstanceOf(MessageStore);
    expect(instance.recentMessage).toBeInstanceOf(RecentMessage);
  });

  it('should inject dependencies', () => {
    @Module()
    class MessageStore {}
    @Module({
      deps: ['MessageStore'],
    })
    class RecentMessage {
      constructor({ messageStore }) {
        this.messageStore = messageStore;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'MessageStore', useClass: MessageStore },
        { provide: 'RecentMessage', useClass: RecentMessage },
      ],
    })
    class Root extends RcModule {}
    const instance = Injector.bootstrap(Root);
    expect(instance.recentMessage.messageStore).toBeInstanceOf(MessageStore);
  });

  it('should support useExisting values', () => {
    @ModuleFactory({
      providers: [{ provide: 'Options', useValue: { value: 'value' } }],
    })
    class ParentRootModule {}

    @ModuleFactory({
      providers: [
        {
          provide: 'Options',
          useValue: { key: 'key' },
          spread: true,
          merge: true,
        },
        { provide: 'ExistingOptions', useExisting: 'Options' },
      ],
    })
    class TestRootModule extends ParentRootModule {
      constructor({ options, existingOptions }) {
        super();
        this.options = options;
        this.existingOptions = existingOptions;
      }
    }
    const instance = Injector.bootstrap(TestRootModule);
    expect(instance.existingOptions).toEqual(instance.options);
  });

  it('dependency name should be consistent with provider token', () => {
    @Module({
      deps: ['Module'],
    })
    class A {
      constructor({ module }) {
        this.module = module;
      }
    }

    @Module()
    class B {}

    @ModuleFactory({
      providers: [
        { provide: 'Module', useClass: B },
        { provide: 'TestModule', useClass: A },
      ],
    })
    class Root {
      constructor({ module, testModule }) {
        this.module = module;
        this.testModule = testModule;
      }
    }

    const instance = Injector.bootstrap(Root);
    expect(instance.testModule.module).toBeInstanceOf(B);
    expect(instance.testModule).toBeInstanceOf(A);
    expect(instance.module).toBeInstanceOf(B);
  });

  it('should handle circular dependency', () => {
    function circular() {
      @Module({
        deps: ['ModuleC'],
      })
      class ModuleA {}

      @Module({
        deps: ['ModuleA'],
      })
      class ModuleB {}

      @Module({
        deps: ['ModuleB'],
      })
      class ModuleC {}

      @ModuleFactory({
        providers: [
          { provide: 'ModuleA', useClass: ModuleA },
          { provide: 'ModuleB', useClass: ModuleB },
          { provide: 'ModuleC', useClass: ModuleC },
        ],
      })
      class RootModule {}
      Injector.bootstrap(RootModule);
    }
    expect(circular).toThrow();
  });

  it('should support private provider injection', () => {
    @Module()
    class FakeModule {}
    @Module()
    class FakeModule1 {}

    @ModuleFactory({
      providers: [
        { provide: 'FakeModule1', useClass: FakeModule1 },
        { provide: 'FakeModule', useClass: FakeModule, private: true },
      ],
    })
    class RootModule {
      constructor({ fakeModule, fakeModule1 }) {
        this.fakeModule = fakeModule;
        this.fakeModule1 = fakeModule1;
      }
    }

    const instance = Injector.bootstrap(RootModule);
    expect(instance.fakeModule).toBeUndefined();
    expect(instance.fakeModule1).toBeInstanceOf(FakeModule1);
  });

  it('should also inject injector into module', () => {
    @Module({
      deps: ['FakeModule'],
    })
    class TestModule {
      constructor({ injector }) {
        this.injector = injector;
      }
    }

    @Module()
    class FakeModule {
      constructor({ injector }) {
        this.injector = injector;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'FakeModule', useClass: FakeModule },
        { provide: 'TestModule', useClass: TestModule },
      ],
    })
    class RootModule {
      constructor({ fakeModule, testModule }) {
        this.fakeModule = fakeModule;
        this.testModule = testModule;
      }
    }

    const instance = Injector.bootstrap(RootModule);
    expect(instance.fakeModule.injector).toBeInstanceOf(Injector);
    expect(instance.testModule.injector).toBeInstanceOf(Injector);
  });

  it('should support ModuleFactory inheritance', () => {
    @Module()
    class ModuleA {}

    @Module()
    class ModuleB {}

    @ModuleFactory({
      providers: [{ provide: 'ModuleB', useClass: ModuleB }],
    })
    class RootModule extends RcModule {}

    @ModuleFactory({
      providers: [{ provide: 'ModuleA', useClass: ModuleA }],
    })
    class ChildModule extends RootModule {}
    const childModule = Injector.bootstrap(ChildModule);
    expect(childModule.moduleA).toBeInstanceOf(ModuleA);
    expect(childModule.moduleB).toBeInstanceOf(ModuleB);
  });

  it('should support value inheritance', () => {
    @ModuleFactory({
      providers: [
        {
          provide: 'Options',
          useValue: { appKey: 'appKey', appSecret: 'appSecret' },
        },
      ],
    })
    class RootModule extends RcModule {}

    @ModuleFactory({
      providers: [
        { provide: 'Options', useValue: { appKey: 'newAppKey' }, merge: true },
      ],
    })
    class ChildModule extends RootModule {}
    const childModule = Injector.bootstrap(ChildModule);
    expect(childModule.options).toEqual({
      appKey: 'newAppKey',
      appSecret: 'appSecret',
    });
  });

  it('should support value overwrite', () => {
    @ModuleFactory({
      providers: [
        {
          provide: 'Options',
          useValue: { appKey: 'appKey', appSecret: 'appSecret' },
        },
      ],
    })
    class RootModule {}

    @ModuleFactory({
      providers: [{ provide: 'Options', useValue: { appKey: 'newAppKey' } }],
    })
    class ChildModule extends RootModule {
      constructor({ options }) {
        super();
        this.options = options;
      }
    }
    const childModule = Injector.bootstrap(ChildModule);
    expect(childModule.options).toEqual({
      appKey: 'newAppKey',
    });
  });

  it('should throw when module deps is not found', () => {
    function moduleNotFound() {
      @Module()
      class ModuleA {}

      @Module({
        deps: ['ModuleA', 'TestModuleOptions'],
      })
      class TestModule {}

      @ModuleFactory({
        providers: [
          { provide: 'ModuleA', useClass: ModuleA },
          { provide: 'TestModule', useClass: TestModule },
        ],
      })
      class ChildModule {}
      Injector.bootstrap(ChildModule);
    }
    expect(moduleNotFound).toThrow();
  });

  it('should not throw when module deps is optional', () => {
    @Module()
    class ModuleA {}

    @Module({
      deps: ['ModuleA', { dep: 'TestModuleOptions', optional: true }],
    })
    class TestModule {}

    @ModuleFactory({
      providers: [
        { provide: 'ModuleA', useClass: ModuleA },
        { provide: 'TestModule', useClass: TestModule },
      ],
    })
    class ChildModule {
      constructor({ testModule }) {
        expect(testModule).toBeInstanceOf(TestModule);
      }
    }
    Injector.bootstrap(ChildModule);
  });

  it('should inheritant deps correctly', () => {
    @Module({
      deps: [{ dep: 'Prefix', optional: true }],
    })
    class ModuleA {}

    @Module({
      deps: ['ModuleA', { dep: 'TestModuleOptions', optional: true }],
    })
    class TestModule extends ModuleA {
      constructor({ testModuleOptions }) {
        super();
        this.testModuleOptions = testModuleOptions;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'TestModuleOptions', useValue: { key: 'key' } },
        { provide: 'ModuleA', useClass: ModuleA },
        { provide: 'TestModule', useClass: TestModule },
      ],
    })
    class ChildModule {
      constructor({ testModule }) {
        this.testModule = testModule;
      }
    }
    const testModule = Injector.bootstrap(ChildModule).testModule;
    expect(testModule).toBeInstanceOf(TestModule);
    expect(testModule.testModuleOptions).toEqual({
      key: 'key',
    });
  });

  it('should get value if provided when module deps is optional', () => {
    @Module()
    class ModuleA {}

    @Module({
      deps: ['ModuleA', { dep: 'TestModuleOptions', optional: true }],
    })
    class TestModule {
      constructor({ testModuleOptions }) {
        this.testModuleOptions = testModuleOptions;
      }
    }

    @ModuleFactory({
      providers: [
        { provide: 'TestModuleOptions', useValue: { key: 'key' } },
        { provide: 'ModuleA', useClass: ModuleA },
        { provide: 'TestModule', useClass: TestModule },
      ],
    })
    class ChildModule {
      constructor({ testModule }) {
        expect(testModule).toBeInstanceOf(TestModule);
        expect(testModule.testModuleOptions).toEqual({
          key: 'key',
        });
      }
    }
    Injector.bootstrap(ChildModule);
  });

  it('should support @Library decorator', () => {
    const testConfig = { test: 'test' };

    @Library({
      deps: [{ dep: 'Config', optional: true }],
    })
    class TestLibrary {
      constructor({ config }) {
        this.config = config;
      }
    }

    @Module()
    class TestModule extends TestLibrary {}

    @ModuleFactory({
      providers: [
        { provide: 'TestModule', useClass: TestModule },
        { provide: 'Config', useValue: testConfig, private: true },
      ],
    })
    class TestModuleFactory {
      constructor({ testModule }) {
        this.testModule = testModule;
      }
    }
    const testFactory = Injector.bootstrap(TestModuleFactory);
    expect(testFactory.testModule.config).toBe(testConfig);
  });

  it('should support hierarchical injector and reverse resolve', () => {
    @Module({
      deps: ['Utils'],
    })
    class TestModule {
      constructor({ utils }) {
        this.utils = utils;
      }
    }

    @Module()
    class Strings {
      toUpperCase(str) {
        return String(str).toUpperCase();
      }
    }

    @ModuleFactory({
      providers: [
        {
          provide: 'Strings',
          useClass: Strings,
        },
      ],
    })
    class Util {
      constructor({ strings }) {
        this.strings = strings;
      }
    }

    @ModuleFactory({
      providers: [
        // Utils should be reverse resolved by modules
        { provide: 'TestModule', useClass: TestModule },
        { provide: 'Utils', useClass: Util, private: true },
      ],
    })
    class Root {
      constructor({ testModule }) {
        this.testModule = testModule;
      }
    }

    const root = Injector.bootstrap(Root);
    expect(root.testModule.utils.strings).toEqual(expect.any(Object));
  });

  it('should make sure module will not be affected by decorator', () => {
    @Module()
    class TestModule {
      test() {
        return true;
      }
    }

    @Library()
    class TestLibrary {
      test() {
        return true;
      }
    }

    @ModuleFactory()
    class TestModuleFactory {
      test() {
        return true;
      }
    }

    const tm = new TestModule();
    const tl = new TestLibrary();
    const tmf = new TestModuleFactory();

    expect(tm).toBeInstanceOf(TestModule);
    expect(tl).toBeInstanceOf(TestLibrary);
    expect(tmf).toBeInstanceOf(TestModuleFactory);

    expect(tm.test()).toBe(true);
    expect(tl.test()).toBe(true);
    expect(tmf.test()).toBe(true);
  });
});
