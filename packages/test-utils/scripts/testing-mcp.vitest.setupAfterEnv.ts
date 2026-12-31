import {
  fireEvent,
  screen,
  userEvent,
  waitFor,
} from '@ringcentral-integration/test-utils';
import { connect } from 'testing-mcp';
import { afterEach, expect, vi } from 'vitest';

const timeout = 60 * 60 * 1000;

vi.setConfig({ testTimeout: timeout, hookTimeout: timeout });

const originalWebSocket = global.WebSocket;

afterEach(async () => {
  const state = expect.getState();
  globalThis.WebSocket = originalWebSocket;
  await connect({
    daemonWaitTimeout: timeout,
    filePath: state.testPath,
    context: {
      userEvent,
      screen,
      fireEvent,
      waitFor,
    },
  });
}, timeout);
