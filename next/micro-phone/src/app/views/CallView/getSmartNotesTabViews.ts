type SmartNotesTabView = 'notes' | 'transcript';

export function getSmartNotesTabViews({
  isCallEnd,
  afterCallEnd,
  hasSmartNote,
  variant,
}: {
  isCallEnd?: boolean;
  afterCallEnd?: boolean;
  hasSmartNote: boolean;
  variant: 'expanded' | 'history' | 'postCall';
}): SmartNotesTabView[] {
  const ended = afterCallEnd ?? isCallEnd;
  if (ended && hasSmartNote) {
    return ['notes', 'transcript'];
  }

  if (variant === 'expanded') {
    return ['notes'];
  }

  return [];
}
