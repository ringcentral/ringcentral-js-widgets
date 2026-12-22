import { vi } from 'vitest';
global.chrome = global.chrome ?? {
  runtime: {
    onMessage: {
      addListener: (listener: unknown) => {},
      removeListener: (listener: unknown) => {},
    },
    sendMessage: (message: unknown) => {},
  },
  tabs: {
    query: (queryInfo: chrome.tabs.QueryInfo) => {},
    sendMessage: (tabId: number, message: unknown) => {},
  },
};
// vitest throws when a mock with `mockReturnValue` is constructed with `new`;
// a plain implementation keeps jest semantics (primitive return is ignored
// on `new`, returned on direct calls)
global.MediaStream = vi.fn(function MediaStream(this: unknown) {
  return true as unknown as MediaStream;
}) as unknown as typeof MediaStream;
global.RTCPeerConnection = vi.fn(function RTCPeerConnection(this: unknown) {
  return true as unknown as RTCPeerConnection;
}) as unknown as typeof RTCPeerConnection;
