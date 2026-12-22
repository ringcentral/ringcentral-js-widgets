export const sessionStatus = {
  setup: 'setup',
  connecting: 'connecting',
  connected: 'connected',
  onHold: 'onHold',
  onMute: 'onMute',
  replaced: 'replaced',
  finished: 'finished',
} as const;

export type SessionStatus = (typeof sessionStatus)[keyof typeof sessionStatus];

export default sessionStatus;
