import Container from '../container';

describe('Container', () => {
  class A {}
  class B {}
  describe('#has', () => {
    it('should search locally firstly', () => {
      const container = new Container();
      container.set('A', A);
      expect(container.has('A')).toBe(true);
    });

    it('should search from parent container', () => {
      const container = new Container();
      const parentContainer = new Container();
      container.set('A', A);
      parentContainer.set('B', B);
      container.setParent(parentContainer);
      expect(container.has('B')).toBe(true);
    });

    it('should return false when no record is found', () => {
      const container = new Container();
      expect(container.has('A')).toBe(false);
    });
  });

  describe('#get', () => {
    it('should search locally firstly', () => {
      const container = new Container();
      container.set('A', A);
      expect(container.get('A')).toBe(A);
    });

    it('should search from parent container', () => {
      const container = new Container();
      const parentContainer = new Container();
      container.set('A', A);
      parentContainer.set('B', B);
      container.setParent(parentContainer);
      expect(container.get('B')).toBe(B);
    });

    it('should throw an error when no record is found', () => {
      const container = new Container();
      const throws = () => container.get('A');
      expect(throws).toThrow('Cannot find provider [A] in Container');
    });
  });
});
