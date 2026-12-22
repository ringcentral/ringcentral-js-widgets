import { vi } from 'vitest';
global.MediaStream = vi.fn(function MediaStream() {
  return true;
}) as unknown as typeof MediaStream;
global.RTCPeerConnection = vi.fn(function RTCPeerConnection() {
  return true;
}) as unknown as typeof RTCPeerConnection;
