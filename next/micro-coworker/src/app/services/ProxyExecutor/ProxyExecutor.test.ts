import {
  CompanyContacts,
  ContactMatcher,
  ContactSearch,
} from '@ringcentral-integration/micro-contacts/src/app/services';
import { vi } from 'vitest';

import { ProxyExecutor } from './';

const { mockCompanyContacts } = vi.hoisted(() => ({
  mockCompanyContacts: vi.fn(),
}));

vi.mock(
  '@ringcentral-integration/micro-contacts/src/app/services',
  async (importOriginal) => ({
    ...(await importOriginal<
      typeof import('@ringcentral-integration/micro-contacts/src/app/services')
    >()),
    CompanyContacts: vi.fn(function CompanyContacts() {
      return mockCompanyContacts;
    }),
  }),
);

describe('ProxyExecutor', () => {
  let proxyExecutor: ProxyExecutor;
  const mockPortManager = vi.fn();
  const mockCoworker = {
    isMain: true,
    isCoworker: true,
    addProxyModules: vi.fn(),
    addIgnoreSyncStateKeys: vi.fn(),
    transport: {
      emit: vi.fn(),
      listen: vi.fn().mockImplementation((event, callback) => {
        callback();
      }),
    },
  };
  const mockContactMatcher = {
    ready: true,
    asyncGetQueries: vi.fn(),
    triggerMatch: vi.fn(),
    _getQueries: vi.fn(),
  };
  const mockContactSearch = vi.fn();
  const mockStorage = vi.fn();
  vi.spyOn(ProxyExecutor.prototype, 'handleContactMatch' as never);

  beforeEach(() => {
    proxyExecutor = new ProxyExecutor(
      mockPortManager,
      mockCoworker,
      mockContactMatcher,
      mockContactSearch,
      mockStorage,
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
  });

  describe('ProxyExecutor', () => {
    it('Should add proxyModules and addIgnoreSyncStateKeys into Coworkers', () => {
      expect(mockCoworker.addProxyModules).toHaveBeenCalledWith([
        ContactMatcher,
        ContactSearch,
        CompanyContacts,
      ]);
      expect(mockCoworker.addIgnoreSyncStateKeys).toHaveBeenCalledWith([
        'status',
      ]);
      expect(ProxyExecutor.prototype.handleContactMatch).toHaveBeenCalled();
      expect(mockCoworker.transport.listen).toHaveBeenCalledWith(
        'getQueries',
        expect.any(Function),
      );
      expect(mockContactMatcher._getQueries).toHaveBeenCalled();

      mockContactMatcher.asyncGetQueries();
      expect(mockCoworker.transport.emit).toHaveBeenCalledWith('getQueries');
    });
  });
});
