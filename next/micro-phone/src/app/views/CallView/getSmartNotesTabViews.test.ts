import { getSmartNotesTabViews } from './getSmartNotesTabViews';

describe('getSmartNotesTabViews', () => {
  it('only exposes AI notes while a call is active', () => {
    expect(
      getSmartNotesTabViews({
        afterCallEnd: false,
        hasSmartNote: false,
        variant: 'expanded',
      }),
    ).toEqual(['notes']);
  });

  it('exposes notes and transcript after a noted call ends', () => {
    expect(
      getSmartNotesTabViews({
        afterCallEnd: true,
        hasSmartNote: true,
        variant: 'history',
      }),
    ).toEqual(['notes', 'transcript']);
  });
});
