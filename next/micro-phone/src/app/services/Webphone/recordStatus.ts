export const recordStatus = {
  idle: 'idle',
  pending: 'pending',
  recording: 'recording',
  noAccess: 'noAccess',
} as const;

export type RecordStatus = (typeof recordStatus)[keyof typeof recordStatus];

export default recordStatus;
