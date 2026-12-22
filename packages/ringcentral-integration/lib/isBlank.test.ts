import isBlank from './isBlank';

describe('isBlank', () => {
  it('should return true when string is blank', () => {
    expect(isBlank('')).toBe(true);
  });

  it('should return true when string is null', () => {
    expect(isBlank(null)).toBe(true);
  });

  it('should return true when string is undefined', () => {
    expect(isBlank()).toBe(true);
  });

  it('should return true when string is one space', () => {
    expect(isBlank(' ')).toBe(true);
  });

  it('should return true when string is multiply space', () => {
    expect(isBlank('  ')).toBe(true);
  });

  it('should return false when string is not blank with number', () => {
    expect(isBlank('1')).toBe(false);
  });

  it('should return false when string is not blank with letter', () => {
    expect(isBlank('aa')).toBe(false);
  });

  it('should return false when string is not blank with letter and space', () => {
    expect(isBlank('aa ')).toBe(false);
  });
});
