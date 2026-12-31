import detectDefaultLocale from '.';

describe('detectDefaultLocale', () => {
  it('should be a function', () => {
    expect(detectDefaultLocale).toBeInstanceOf(Function);
  });
  it('should return default locale of en-US in node', () => {
    delete global.navigator;
    expect(detectDefaultLocale()).toBe('en-US');
  });
  it('should accept defaultLocale parameter and use that as default', () => {
    delete global.navigator;
    expect(detectDefaultLocale('fo-BA')).toBe('fo-BA');
  });
  it('should use navigator.languages[0] as default if available', () => {
    global.navigator = {
      languages: ['fo-Ba'],
    };
    expect(detectDefaultLocale()).toBe('fo-BA');
    delete global.navigator;
  });
  it('should try to check navigator.language if navigator.languages is not availble', () => {
    global.navigator = {
      languages: [],
      language: 'te-ST',
    };
    expect(detectDefaultLocale()).toBe('te-ST');
    global.navigator = {
      language: 'te-ST',
    };
    expect(detectDefaultLocale()).toBe('te-ST');
    delete global.navigator;
  });
  it('should fall back to default if navigator does not have language info', () => {
    global.navigator = {};
    expect(detectDefaultLocale('ro-GE')).toBe('ro-GE');
    delete global.navigator;
  });
});
