import * as services from '.';

describe('services index', () => {
  it('exports all services correctly', () => {
    expect(services.CPRClient).toBeDefined();
    expect(services.Feedback).toBeDefined();
    expect(services.QuickAccess).toBeDefined();
    expect(services.UserGuide).toBeDefined();
    expect(services.IntegrationConfig).toBeDefined();
    expect(services.ClientSettings).toBeDefined();
    expect(services.CustomPreferences).toBeDefined();
  });
});
