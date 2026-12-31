import type { Call } from '@ringcentral-integration/commons/interfaces/Call.interface';
import { renderHook } from '@testing-library/react';
import { vi } from 'vitest';

import { useContactRenderInfoFromCall } from './useContactRenderInfo';

vi.mock('@ringcentral-integration/micro-core/src/app/hooks', () => ({
  useLocale: () => ({
    t: (key: string) => key,
  }),
}));

vi.mock('@ringcentral-integration/next-core', async () => ({
  ...(await vi.importActual<
    typeof import('@ringcentral-integration/next-core')
  >('@ringcentral-integration/next-core')),
  useContainer: () => undefined,
}));

vi.mock('./components', () => ({
  ContactDisplayRender: () => null,
  useFormatExtOrPhoneNumber: (info: { phoneNumber?: string } = {}) =>
    info.phoneNumber || '',
  useGetContactDisplayTextFn: () => () => '',
}));

describe('useContactRenderInfoFromCall', () => {
  test('preserves Avatar and DisplayName identity when incoming call data is unchanged', () => {
    const call = {
      direction: 'Inbound',
      from: {
        phoneNumber: '+16505550100',
      },
      to: {
        phoneNumber: '+16505550101',
      },
      fromMatches: [],
      toMatches: [],
      webphoneSession: {},
    } as unknown as Call;

    const { result, rerender } = renderHook(() =>
      useContactRenderInfoFromCall(call),
    );
    const firstAvatar = result.current.Avatar;
    const firstDisplayName = result.current.DisplayName;

    rerender();

    expect(result.current.Avatar).toBe(firstAvatar);
    expect(result.current.DisplayName).toBe(firstDisplayName);
  });
});
