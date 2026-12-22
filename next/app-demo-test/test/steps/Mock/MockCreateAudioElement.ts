vi.mock(
  '@ringcentral-integration/micro-phone/src/app/services/VolumeInspector/utils/createAudioElement',
  () => ({
    createAudioElement: () => ({
      src: '',
      srcObject: '',
      volume: 0,
      currentTime: 0,
      captureStream: vi.fn(),
      play: vi.fn(),
      pause: vi.fn(),
      setSinkId: vi.fn(),
    }),
  }),
);
