import { removeSDKNonISO8859Chars } from '@ringcentral-integration/core';
import type { BrandConfig } from '@ringcentral-integration/micro-core/src/app/services';
import { SDK } from '@ringcentral/sdk';
import { vi } from 'vitest';

import { createSDK } from '../../../src/app/services/Client/createSDK';

// Mock the SDK constructor
vi.mock('@ringcentral/sdk', () => ({
  __esModule: true,
  // the SDK is constructed with `new`; a plain vi.fn() would throw under
  // vitest when used as a constructor
  SDK: vi.fn(function SDK(this: any) {
    Object.assign(this, {});
  }),
}));
// Mock the removeSDKNonISO8859Chars function
vi.mock('@ringcentral-integration/core', () => ({
  removeSDKNonISO8859Chars: vi.fn((config) => config),
}));

describe('createSDK', () => {
  const mockSdkConfig = {
    clientId: 'test-client-id',
    clientSecret: 'test-client-secret',
    server: 'https://test-server.com',
  };

  beforeEach(() => {
    // Clear all mocks before each test
    vi.clearAllMocks();
    (removeSDKNonISO8859Chars as any).mockClear();
  });

  it('should create SDK instance with sanitized config', () => {
    // Arrange
    const expectedConfig = { ...mockSdkConfig };

    // Act
    createSDK(mockSdkConfig, undefined);

    // Assert
    expect(removeSDKNonISO8859Chars).toHaveBeenCalledWith(mockSdkConfig);
    expect(SDK).toHaveBeenCalledWith(expectedConfig);
  });

  it('should set brandId to undefined when brand code is "rc"', () => {
    // Arrange
    const brandConfig = {
      id: 'test-brand-id',
      code: 'rc',
      name: 'Test Brand',
    } as BrandConfig;
    const expectedConfig = {
      ...mockSdkConfig,
      brandId: undefined,
    };

    // Act
    createSDK(mockSdkConfig, brandConfig);

    // Assert
    expect(removeSDKNonISO8859Chars).toHaveBeenCalledWith(mockSdkConfig);
    expect(SDK).toHaveBeenCalledWith(expectedConfig);
  });

  it('should set brandId when brand code is not "rc"', () => {
    // Arrange
    const brandConfig = {
      id: 'test-brand-id',
      code: 'other',
      name: 'Test Brand',
    } as BrandConfig;
    const expectedConfig = {
      ...mockSdkConfig,
      brandId: 'test-brand-id',
    };

    // Act
    createSDK(mockSdkConfig, brandConfig);

    // Assert
    expect(removeSDKNonISO8859Chars).toHaveBeenCalledWith(mockSdkConfig);
    expect(SDK).toHaveBeenCalledWith(expectedConfig);
  });

  it('should not modify brandId when brandConfig is undefined', () => {
    // Arrange
    const expectedConfig = { ...mockSdkConfig };

    // Act
    createSDK(mockSdkConfig, undefined);

    // Assert
    expect(removeSDKNonISO8859Chars).toHaveBeenCalledWith(mockSdkConfig);
    expect(SDK).toHaveBeenCalledWith(expectedConfig);
  });

  it('should return the created SDK instance', () => {
    // Arrange
    const mockSdkInstance = { foo: 'bar' };
    vi.mocked(SDK).mockImplementation(function SDK(this: any) {
      // returning the object makes `new SDK()` resolve to it (vitest requires
      // class-like function implementations for constructed mocks)
      return mockSdkInstance;
    } as unknown as (...args: any[]) => any);

    // Act
    const result = createSDK(mockSdkConfig, undefined);

    // Assert
    expect(result).toBe(mockSdkInstance);
  });

  it('should preserve the configured brandId when a fallback brand config is passed', () => {
    const sdkConfig = {
      ...mockSdkConfig,
      brandId: 'configured-brand-id',
    };
    const fallbackBrandConfig = {
      id: '3460',
      code: 'bt',
      name: 'BT Cloud Work',
    } as BrandConfig;

    createSDK(sdkConfig, fallbackBrandConfig);

    expect(SDK).toHaveBeenCalledWith(sdkConfig);
  });
});
