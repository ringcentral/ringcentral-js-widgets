import { AppFeatures } from '../../src/app/services/AppFeatures/AppFeatures';

const createAppFeatures = ({
  available = true,
  smsEnabled = true,
  params = [
    { name: 'callQueueSupported', value: 'true' },
    { name: 'siteSupported', value: 'false' },
  ],
  features = {},
}: {
  available?: boolean;
  smsEnabled?: boolean;
  params?: Array<{ name: string; value: string }>;
  features?: Record<string, { available?: boolean }>;
} = {}) =>
  Object.assign(Object.create(AppFeatures.prototype), {
    _extensionFeatures: {
      features: {
        MessageThreads: {
          available,
          params,
        },
        ...features,
      },
    },
    _featureConfiguration: {
      SMS: smsEnabled,
    },
  }) as AppFeatures;

describe('AppFeatures', () => {
  it('reads MessageThreads permission and support params', () => {
    const appFeatures = createAppFeatures();

    expect(appFeatures.hasMessageThreadsPermission).toBe(true);
    expect(appFeatures.hasMessageThreadCallQueueSupported).toBe(true);
    expect(appFeatures.hasMessageThreadSiteSupported).toBe(false);
  });

  it('disables MessageThreads support when feature or SMS config is disabled', () => {
    expect(
      createAppFeatures({ available: false }).hasMessageThreadsPermission,
    ).toBe(false);
    expect(
      createAppFeatures({ smsEnabled: false }).hasMessageThreadsPermission,
    ).toBe(false);
    expect(
      createAppFeatures({ smsEnabled: false })
        .hasMessageThreadCallQueueSupported,
    ).toBe(false);
  });

  it('requires true string values for MessageThreads support params', () => {
    const appFeatures = createAppFeatures({
      params: [
        { name: 'callQueueSupported', value: 'false' },
        { name: 'siteSupported', value: 'true' },
      ],
    });

    expect(appFeatures.hasMessageThreadCallQueueSupported).toBe(false);
    expect(appFeatures.hasMessageThreadSiteSupported).toBe(true);
  });

  describe('hasCallRecordingPermission', () => {
    it('allows on-demand recording for either call direction', () => {
      const appFeatures = createAppFeatures({
        features: {
          OnDemandCallRecording: { available: true },
          AutoInboundCallRecording: { available: false },
          AutoOutboundCallRecording: { available: false },
        },
      });

      expect(appFeatures.hasCallRecordingPermission('Inbound')).toBe(true);
      expect(appFeatures.hasCallRecordingPermission('Outbound')).toBe(true);
    });

    it('allows automatic recording only for the enabled call direction', () => {
      const appFeatures = createAppFeatures({
        features: {
          AutoInboundCallRecording: { available: true },
          AutoOutboundCallRecording: { available: false },
        },
      });

      expect(appFeatures.hasCallRecordingPermission('Inbound')).toBe(true);
      expect(appFeatures.hasCallRecordingPermission('Outbound')).toBe(false);
    });

    it('does not treat the mute feature as recording permission', () => {
      const appFeatures = createAppFeatures({
        features: {
          AutoCallRecordingMute: { available: true },
          AutoInboundCallRecording: { available: false },
          AutoOutboundCallRecording: { available: false },
        },
      });

      expect(appFeatures.hasAutoCallRecordingMute).toBe(true);
      expect(appFeatures.hasCallRecordingPermission('Inbound')).toBe(false);
      expect(appFeatures.hasCallRecordingPermission('Outbound')).toBe(false);
    });
  });

  describe('isAutoCallRecording', () => {
    it('matches inbound direction case-insensitively', () => {
      const appFeatures = createAppFeatures({
        features: {
          AutoInboundCallRecording: { available: true },
          AutoOutboundCallRecording: { available: false },
        },
      });

      expect(appFeatures.isAutoCallRecording('Inbound')).toBe(true);
      expect(appFeatures.isAutoCallRecording('inbound')).toBe(true);
      expect(appFeatures.isAutoCallRecording('Outbound')).toBe(false);
      expect(appFeatures.isAutoCallRecording('outbound')).toBe(false);
      expect(appFeatures.isAutoCallRecording(undefined)).toBe(false);
    });

    it('matches outbound direction case-insensitively', () => {
      const appFeatures = createAppFeatures({
        features: {
          AutoInboundCallRecording: { available: false },
          AutoOutboundCallRecording: { available: true },
        },
      });

      expect(appFeatures.isAutoCallRecording('Inbound')).toBe(false);
      expect(appFeatures.isAutoCallRecording('Outbound')).toBe(true);
      expect(appFeatures.isAutoCallRecording('outbound')).toBe(true);
      expect(appFeatures.isAutoCallRecording(undefined)).toBe(false);
    });

    it('returns false when neither direction supports automatic recording', () => {
      const appFeatures = createAppFeatures({
        features: {
          AutoInboundCallRecording: { available: false },
          AutoOutboundCallRecording: { available: false },
        },
      });

      expect(appFeatures.isAutoCallRecording('Inbound')).toBe(false);
      expect(appFeatures.isAutoCallRecording('Outbound')).toBe(false);
      expect(appFeatures.isAutoCallRecording(undefined)).toBe(false);
    });
  });
});
