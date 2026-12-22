import validateAreaCode from '.';

describe('validateAreaCode', () => {
  it('should return true when areaCode is 650', () => {
    expect(validateAreaCode('650')).toBe(true);
  });
  it('should return true when areaCode is ""', () => {
    expect(validateAreaCode('')).toBe(true);
  });
  it('should return true when areaCode is " "', () => {
    expect(validateAreaCode(' ')).toBe(true);
  });
  it('should return true when areaCode is "   "', () => {
    expect(validateAreaCode('   ')).toBe(true);
  });
  it('should return true when areaCode is "    "', () => {
    expect(validateAreaCode('    ')).toBe(true);
  });
  it('should return true when areaCode is undefined', () => {
    expect(validateAreaCode(undefined)).toBe(true);
  });
  it('should return false when areaCode is null', () => {
    expect(validateAreaCode(null)).toBe(false);
  });
  it('should return false when areaCode is "011"', () => {
    expect(validateAreaCode('011')).toBe(false);
  });
  it('should return false when areaCode is "11"', () => {
    expect(validateAreaCode('11')).toBe(false);
  });
  it('should return false when areaCode is "1122"', () => {
    expect(validateAreaCode('1122')).toBe(false);
  });
});
