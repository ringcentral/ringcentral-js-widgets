import cleanNumber from '.';

describe('cleanNumber', () => {
  test(`should return numeric values if number only contains numeric values`, () => {
    expect(cleanNumber('6508370092')).toBe('6508370092');
  });
  test(`should return '' if number is iamn%@onedi!@$%^&()_=\\][';/.,~nu><.,,?/mber`, () => {
    expect(cleanNumber("iamn%@onedi!@$%^&()_=\\][';/.,~nu><.,,?/mber")).toBe(
      '',
    );
  });

  test(`should return numeric values with * if number contains numeric values and *`, () => {
    expect(cleanNumber('6508370092*101')).toBe('6508370092*101');
  });
  test(`should return leading * if number contains leading *`, () => {
    expect(cleanNumber('*101')).toBe('*101');
  });

  test(`should return numeric values with * if number contains numeric values and #`, () => {
    expect(cleanNumber('6508370092#101')).toBe('6508370092*101');
  });
  test(`should return leading * if number contains leading #`, () => {
    expect(cleanNumber('#101')).toBe('*101');
  });

  test(`should return leading + if number contains leading +`, () => {
    expect(cleanNumber('+16508370092')).toBe('+16508370092');
  });
  test(`should not return + if + is not leading`, () => {
    expect(cleanNumber('165+08370092')).toBe('16508370092');
  });

  test(`should return numeric value with +, * if number is +abc*10d1`, () => {
    expect(cleanNumber('+abc*10d1')).toBe('+*101');
  });
  test(`should return numeric value with +, * if number is +abc#10d1`, () => {
    expect(cleanNumber('+abc#10d1')).toBe('+*101');
  });
});
