import { MemoryStorage } from '.';

describe('MemoryStorage', () => {
  it('should be a constructor function', () => {
    expect(MemoryStorage).toBeInstanceOf(Function);
    expect(() => new MemoryStorage()).not.toThrow();
    const instance = new MemoryStorage();
    expect(instance).toBeDefined();
    expect(instance instanceof MemoryStorage).toBe(true);
  });
  describe('MemoryStorage instance', () => {
    it('should have function getItem', () => {
      const instance = new MemoryStorage();
      expect(instance.getItem).toBeInstanceOf(Function);
    });
    it('should have function setItem', () => {
      const instance = new MemoryStorage();
      expect(instance.setItem).toBeInstanceOf(Function);
    });
    it('should have function removeItem', () => {
      const instance = new MemoryStorage();
      expect(instance.removeItem).toBeInstanceOf(Function);
    });
    it('should behave similar to localStorage with getItem, setItem, and removeItem', () => {
      const instance = new MemoryStorage();
      instance.setItem('foo', 'bar');
      expect(instance.getItem('foo')).toBe('bar');
      instance.removeItem('foo');
      expect(instance.getItem('bar')).toBeUndefined();
    });
    it('should have function key', () => {
      const instance = new MemoryStorage();
      expect(instance.key).toBeInstanceOf(Function);
    });
    it('should have property length', () => {
      const instance = new MemoryStorage();
      expect(instance.length).toEqual(expect.any(Number));
    });
    it('should have the correct length', () => {
      const instance = new MemoryStorage();
      [1, 2, 3, 4, 5].forEach((num) => {
        instance.setItem(`foo-${num}`, `bar-${num}`);
        expect(instance.length).toBe(num);
      });
    });
    it('should return storage keys with key function', () => {
      const instance = new MemoryStorage();
      [1, 2, 3, 4, 5].forEach((num, idx) => {
        instance.setItem(`foo-${num}`, `bar-${num}`);
        expect(instance.key(idx)).toBe(`foo-${num}`);
      });
    });
  });
});
