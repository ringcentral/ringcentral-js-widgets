import { SharedAppOptions, testBed } from '@ringcentral-integration/next-core';
import { waitForRenderReady } from '@ringcentral-integration/test-utils';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import React from 'react';
import { type Mock, vi } from 'vitest';

import { Environment } from '../../src/app/services';
import { EnvironmentView } from '../../src/app/views/EnvironmentView/Environment.view';
import { EnvironmentPanel } from '../../src/app/views/EnvironmentView/EnvironmentPanel';

vi.mock('@ringcentral-integration/micro-core/src/app/components', () => ({
  AppMainContent: ({ children }: { children: ReactNode }) => children,
}));

vi.mock('@ringcentral-integration/micro-core/src/app/hooks', async () => {
  const { getTranslateFn } = await import('@ringcentral-integration/utils');
  return {
    useLocale: (...i18n: Parameters<typeof getTranslateFn>) => ({
      t: getTranslateFn(...i18n),
    }),
  };
});

type EnvironmentMock = {
  server: string;
  recordingHost: string;
  enabled: boolean;
  allowDataTracking: boolean;
  debugDataTrackingEnable: boolean;
  enableAiNotes: boolean;
  enablePiiSanitization: boolean;
  mfeDepsInfo: { name: string; entry: string }[];
  setData: Mock;
};

const createEnvironment = (): EnvironmentMock => ({
  server: 'https://platform.devtest.ringcentral.com',
  recordingHost: 'https://recording.example',
  enabled: false,
  allowDataTracking: false,
  debugDataTrackingEnable: false,
  enableAiNotes: true,
  enablePiiSanitization: true,
  mfeDepsInfo: [],
  setData: vi.fn(),
});

const createView = (environment = createEnvironment()) => {
  const app = testBed({
    modules: [
      {
        provide: SharedAppOptions,
        useValue: {
          name: 'environment-view-test',
          type: 'Base',
        },
      },
      {
        provide: Environment,
        useValue: environment,
      },
    ],
    main: EnvironmentView,
    render,
    devOptions: { autoComputed: true },
  });

  app.bootstrap();

  return { app, environment };
};

const openEnvironmentPanel = async () => {
  await waitForRenderReady();
  await act(async () => {
    (window as any).toggleEnv();
  });
  await waitFor(() => {
    expect(screen.getByTestId('environmentPanel')).toBeInTheDocument();
  });
};

describe('EnvironmentView', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders the environment settings through EnvironmentView', async () => {
    const { app } = createView();

    await openEnvironmentPanel();

    expect(screen.getByTestId('aiNotesToggle')).toBeChecked();
    expect(screen.getByText('Enable AI Notes')).toBeInTheDocument();
    expect(screen.queryByTestId('envAiApiUrl')).not.toBeInTheDocument();
    expect(screen.queryByTestId('envSmartNotesEnv')).not.toBeInTheDocument();
    expect(screen.getByTestId('envSave')).toBeDisabled();

    app.destroy();
  });

  it('passes saved environment settings to Environment.setData', async () => {
    const { app, environment } = createView();

    await openEnvironmentPanel();
    fireEvent.click(screen.getByTestId('aiNotesToggle'));
    fireEvent.click(screen.getByTestId('envSave'));

    expect(environment.setData).toHaveBeenCalledWith({
      server: environment.server,
      recordingHost: environment.recordingHost,
      enabled: environment.enabled,
      allowDataTracking: environment.allowDataTracking,
      mfeDepsInfo: '',
      enableAiNotes: false,
    });

    app.destroy();
  });

  it('does not save changes when environment settings are cancelled', async () => {
    const { app, environment } = createView();

    await openEnvironmentPanel();
    fireEvent.click(screen.getByTestId('aiNotesToggle'));
    fireEvent.click(screen.getByTestId('backButton'));

    expect(environment.setData).not.toHaveBeenCalled();
    expect(screen.queryByTestId('environmentPanel')).not.toBeInTheDocument();

    app.destroy();
  });

  it('saves the PII switch through Environment.setData and discards cancelled changes', async () => {
    vi.stubEnv('BUILD_ENVIRONMENT', 'local');
    const { app, environment } = createView();

    await openEnvironmentPanel();
    const toggle = screen.getByLabelText('Mask PII in logs');
    expect(toggle).toBeChecked();
    fireEvent.click(toggle);
    fireEvent.click(screen.getByTestId('backButton'));
    expect(environment.setData).not.toHaveBeenCalled();

    await openEnvironmentPanel();
    expect(screen.getByLabelText('Mask PII in logs')).toBeChecked();
    fireEvent.click(screen.getByLabelText('Mask PII in logs'));
    fireEvent.click(screen.getByTestId('envSave'));
    expect(environment.setData).toHaveBeenCalledWith(
      expect.objectContaining({ enablePiiSanitization: false }),
    );

    app.destroy();
  });

  it('hides the PII switch in prod despite a saved opt-out', async () => {
    vi.stubEnv('BUILD_ENVIRONMENT', 'prod');
    const { app } = createView({
      ...createEnvironment(),
      enablePiiSanitization: false,
    });

    await openEnvironmentPanel();
    expect(screen.queryByLabelText('Mask PII in logs')).not.toBeInTheDocument();

    app.destroy();
  });

  it('defaults to masking PII and only enables Save when the switch differs from its initial value', () => {
    vi.stubEnv('BUILD_ENVIRONMENT', 'local');
    render(
      <EnvironmentPanel
        server="https://platform.devtest.ringcentral.com"
        recordingHost="https://recording.example"
        enabled={false}
        allowDataTracking={false}
        defaultHidden={false}
        onSetData={vi.fn()}
      />,
    );

    const toggle = screen.getByLabelText('Mask PII in logs');
    const save = screen.getByTestId('envSave');
    expect(toggle).toBeChecked();
    expect(save).toBeDisabled();

    fireEvent.click(toggle);
    expect(toggle).not.toBeChecked();
    expect(save).toBeEnabled();

    fireEvent.click(toggle);
    expect(toggle).toBeChecked();
    expect(save).toBeDisabled();
  });

  it.each([
    {
      testId: 'envServerUrl',
      change: (input: HTMLElement) =>
        fireEvent.change(input, {
          target: { value: 'https://platform.example' },
        }),
      expected: { server: 'https://platform.example' },
    },
    {
      testId: 'mfeDepsInfo',
      change: (input: HTMLElement) =>
        fireEvent.change(input, { target: { value: '[]' } }),
      expected: { mfeDepsInfo: '[]' },
    },
    {
      testId: 'envToggle',
      change: fireEvent.click,
      expected: { enabled: true },
    },
    {
      testId: 'envRecordingHost',
      change: (input: HTMLElement) =>
        fireEvent.change(input, {
          target: { value: 'https://another-recording.example' },
        }),
      expected: { recordingHost: 'https://another-recording.example' },
    },
    {
      testId: 'dataTrackingToggle',
      change: (root: HTMLElement) =>
        fireEvent.click(within(root).getByRole('switch')),
      expected: { allowDataTracking: true },
    },
  ])(
    'allows saving a change to $testId alone',
    async ({ testId, change, expected }) => {
      vi.stubEnv('BUILD_ENVIRONMENT', 'local');
      const { app, environment } = createView({
        ...createEnvironment(),
        debugDataTrackingEnable: true,
        mfeDepsInfo: [{ name: 'example', entry: 'https://example.com' }],
      });

      await openEnvironmentPanel();
      const save = screen.getByTestId('envSave');
      expect(save).toBeDisabled();
      change(screen.getByTestId(testId));
      expect(save).toBeEnabled();
      fireEvent.click(save);

      expect(environment.setData).toHaveBeenCalledOnce();
      expect(environment.setData).toHaveBeenCalledWith(
        expect.objectContaining(expected),
      );
      expect(environment.setData.mock.calls[0][0]).not.toHaveProperty(
        'enablePiiSanitization',
      );

      app.destroy();
    },
  );
});
