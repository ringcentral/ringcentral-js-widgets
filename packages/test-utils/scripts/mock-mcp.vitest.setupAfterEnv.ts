import { connect } from 'mock-mcp';
import { beforeEach, expect, vi } from 'vitest';

const timeout = 60 * 60 * 1000;

vi.setConfig({ testTimeout: timeout, hookTimeout: timeout });

beforeEach(async () => {
  const state = expect.getState();
  const mockMcpClient = await connect({
    filePath: state.testPath,
    timeout,
    enableReconnect: true,
  });
  global.mockMcpClient = mockMcpClient;
}, timeout);
