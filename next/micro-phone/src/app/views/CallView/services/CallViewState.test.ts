import {
  Initiator,
  PortManager,
  RouterPlugin,
  SharedAppOptions,
  testBed,
} from '@ringcentral-integration/next-core';
import { EMPTY } from 'rxjs';
import { vi } from 'vitest';

import { CallHistory } from '../../../services/CallHistory';
import { CallMonitor } from '../../../services/CallMonitor';

import { CallViewState } from './CallViewState';

test('a failed forward prefills only an untouched transfer draft', async () => {
  const { instance: callViewState } = testBed({
    main: CallViewState,
    modules: [
      {
        provide: Initiator,
        useValue: { beforeInitialize: vi.fn(), shouldActivate: false },
      },
      { provide: SharedAppOptions, useValue: {} },
      { provide: RouterPlugin, useValue: {} },
      { provide: PortManager, useValue: { shared: false } },
      { provide: CallHistory, useValue: {} },
      { provide: CallMonitor, useValue: { addListener: () => EMPTY } },
    ],
  });
  const forwardNumber = '+16505550100';
  const typedNumber = '+16505550101';
  const recipients = [{ id: 'contact-1', phoneNumber: '+16505550102' }];

  await callViewState.setCallViewState('typed', {
    transferToNumber: typedNumber,
  });
  await callViewState.setCallViewState('selected', {
    transferRecipients: recipients,
  });
  await callViewState.setCallViewState('cleared', {
    transferToNumber: typedNumber,
  });
  await callViewState.setCallViewState('cleared', { transferToNumber: '' });

  for (const callId of ['untouched', 'typed', 'selected', 'cleared']) {
    await callViewState.prefillTransferNumber(callId, forwardNumber);
  }

  expect(callViewState.getCallViewState('untouched').transferToNumber).toBe(
    forwardNumber,
  );
  expect(callViewState.getCallViewState('typed').transferToNumber).toBe(
    typedNumber,
  );
  expect(callViewState.getCallViewState('selected')).toMatchObject({
    transferRecipients: recipients,
    transferToNumber: '',
  });
  expect(callViewState.getCallViewState('cleared').transferToNumber).toBe('');
});
