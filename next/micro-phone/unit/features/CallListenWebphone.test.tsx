import { RcModule } from '@ringcentral-integration/next-core';
import { of } from 'rxjs';
import { vi } from 'vitest';

import { Call } from '../../src/app/services';

// Mock dependencies
class MockToast {
  warning = vi.fn();
  danger = vi.fn();
}

class MockStoragePlugin {
  enable = vi.fn();
}

class MockBrand {
  name = 'Test Brand';
  brandConfig = { allowRegionSettings: true };
}

class MockSoftphone {
  makeCall = vi.fn();
}

class MockRingout {
  makeCall = vi.fn();
}

class MockRegionSettings {
  areaCode = '650';
  countryCode = 'US';
  homeCountryId = '1';
}

class MockCallingSettings {
  isWebphoneMode = true;
  callingMode = 'webphone';
  fromNumber = '+1234567890';
  myLocation = '+1234567890';
  ringoutPrompt = false;
}

class MockExtensionFeatures {
  // Mock implementation
}

class MockNumberValidate {
  validate = vi.fn();
  parseNumbers = vi.fn();
  openNoAreaCodeToast = vi.fn();
  handleValidateToasts = vi.fn();
}

class MockAppFeatures {
  isEDPEnabled = false;
}

class MockPortManager {
  shared = false;
  onServer = vi.fn();
  onMainTabChange$ = of({});
}

class MockActiveCallControl {
  makeCall = vi.fn();
}

class MockWebphone {
  connect = vi.fn().mockResolvedValue(undefined);
  disconnect = vi.fn().mockResolvedValue(undefined);
}

class MockAvailabilityMonitor {
  checkIfHAError = vi.fn().mockReturnValue(false);
}

class MockCallOptions {
  // Mock implementation
}

describe('Call.listenWebphone', () => {
  test('should connect webphone when isWebphoneMode is true', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    mockCallingSettings.isWebphoneMode = true;

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      new MockPortManager() as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    // Call the private listenWebphone method
    await (call as any).listenWebphone();

    expect(mockWebphone.connect).toHaveBeenCalled();
    expect(mockWebphone.disconnect).not.toHaveBeenCalled();
  });

  test('should disconnect webphone when isWebphoneMode is false', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    mockCallingSettings.isWebphoneMode = false;

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      new MockPortManager() as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    // Call the private listenWebphone method
    await (call as any).listenWebphone();

    expect(mockWebphone.disconnect).toHaveBeenCalled();
    expect(mockWebphone.connect).not.toHaveBeenCalled();
  });

  test('should handle webphone connection errors gracefully', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    mockCallingSettings.isWebphoneMode = true;

    const connectionError = new Error('Connection failed');
    mockWebphone.connect = vi.fn().mockRejectedValue(connectionError);

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      new MockPortManager() as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    vi.spyOn(call['logger'], 'error');

    // Call the private listenWebphone method
    await (call as any).listenWebphone();

    expect(call['logger'].error).toHaveBeenCalledWith(
      'webphone process error',
      connectionError,
    );
  });

  test('should handle webphone disconnection errors gracefully', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    mockCallingSettings.isWebphoneMode = false;

    const disconnectionError = new Error('Disconnection failed');
    mockWebphone.disconnect = vi.fn().mockRejectedValue(disconnectionError);

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      new MockPortManager() as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    vi.spyOn(call['logger'], 'error');

    // Call the private listenWebphone method
    await (call as any).listenWebphone();

    expect(call['logger'].error).toHaveBeenCalledWith(
      'webphone process error',
      disconnectionError,
    );
  });

  test('should return early when webphone is not available', async () => {
    const mockCallingSettings = new MockCallingSettings();
    mockCallingSettings.isWebphoneMode = true;

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      new MockPortManager() as any,
      new MockActiveCallControl() as any,
      undefined as any,
      undefined as any, // webphone is undefined
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    // Call the private listenWebphone method
    const result = await (call as any).listenWebphone();

    // Should return early without calling webphone methods
    expect(result).toBeUndefined();
  });

  test('should handle port manager shared mode correctly', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    const mockPortManager = new MockPortManager();
    mockPortManager.shared = true;
    mockPortManager.onServer = vi.fn().mockImplementation((callback) => {
      // Simulate server callback being called
      callback();
      return { unsubscribe: vi.fn() };
    });

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      mockPortManager as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    expect(mockPortManager.onServer).toHaveBeenCalled();
    expect(mockWebphone.connect).toHaveBeenCalled();
  });

  test('should handle port manager non-shared mode correctly', async () => {
    const mockWebphone = new MockWebphone();
    const mockCallingSettings = new MockCallingSettings();
    const mockPortManager = new MockPortManager();
    mockPortManager.shared = false;
    mockPortManager.onServer = vi.fn();

    const call = new Call(
      new MockToast() as any,
      new MockStoragePlugin() as any,
      new MockBrand() as any,
      new MockSoftphone() as any,
      new MockRingout() as any,
      new MockRegionSettings() as any,
      mockCallingSettings as any,
      new MockExtensionFeatures() as any,
      new MockNumberValidate() as any,
      new MockAppFeatures() as any,
      mockPortManager as any,
      new MockActiveCallControl() as any,
      undefined as any,
      mockWebphone as any,
      new MockAvailabilityMonitor() as any,
      new MockCallOptions() as any,
    );

    // In non-shared mode, onServer should not be called
    expect(mockPortManager.onServer).not.toHaveBeenCalled();
    expect(mockWebphone.connect).toHaveBeenCalled();
  });
});
