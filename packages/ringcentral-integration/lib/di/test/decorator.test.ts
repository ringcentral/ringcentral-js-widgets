import { Injector, Library, Module, ModuleFactory } from '..';
import Registry from '../registry/registry';

describe('Module and Library decorator', () => {
  beforeEach(() => {
    Injector.reset();
  });

  it('metadata should be registered', () => {
    @Module()
    class FakeModule {}
    @Library()
    class FakeLib {}
    expect(Registry.moduleRegistry.has(FakeModule)).toBe(true);
    expect(Registry.moduleRegistry.has(FakeLib)).toBe(true);
  });

  it('Module metadata should be regitered', () => {
    const metadata = { deps: [] };
    @Module(metadata)
    class FakeModule {}
    @Library(metadata)
    class FakeLib {}
    expect(Registry.moduleRegistry.get(FakeModule)).toBe(metadata);
    expect(Registry.moduleRegistry.get(FakeLib)).toBe(metadata);
  });

  it('Support empty module metadata', () => {
    @Module()
    class FakeModule {}
    @Library()
    class FakeLib {}
    expect(Registry.moduleRegistry.get(FakeModule)).toBe(null);
    expect(Registry.moduleRegistry.get(FakeLib)).toBe(null);
  });

  it('Throw an error when register invalid module', () => {
    /* eslint-disable */
    function module() {
      @Module([])
      class FakeModule {}
    }
    function library() {
      @Library([])
      class FakeLib {}
    }
    /* eslint-enable */
    expect(module).toThrow();
    expect(library).toThrow();
  });
});

describe('ModuleFactory decorator', () => {
  beforeEach(() => {
    Injector.reset();
  });
  it('metadata should be registered', () => {
    @ModuleFactory()
    class RootModule {}
    expect(Registry.providerRegistry.get(RootModule)).toBe(null);
  });

  it('should register metadata', () => {
    const metadata = { providers: [] };
    @ModuleFactory(metadata)
    class RootModule {}
    expect(Registry.providerRegistry.get(RootModule)).toBe(metadata);
  });

  it('should throw error when metadata is invalid', () => {
    /* eslint-disable */
    function moduleFactory() {
      @ModuleFactory([])
      class RootModule {}
    }
    /* eslint-enable */
    expect(moduleFactory).toThrow();
  });

  it('should throw error when providers is invalid', () => {
    /* eslint-disable */
    function moduleFactory() {
      @ModuleFactory({
        providers: {},
      })
      class RootModule {}
    }
    /* eslint-enable */
    expect(moduleFactory).toThrow();
  });
});
