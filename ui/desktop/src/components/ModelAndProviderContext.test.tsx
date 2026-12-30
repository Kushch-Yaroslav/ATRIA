// Modified by AURVETRA to verify on-demand loading of Secure VM models.
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlTestWrapper } from '../i18n/test-utils';
import {
  GOOSE_SECURE_MODEL_PROVIDER_ID,
  GOOSE_SECURE_UNLOAD_PROFILE_ID,
  GOOSE_SECURE_MODEL_PROFILE_IDS,
} from '../secureModelProfiles';
import { ModelAndProviderProvider, useModelAndProvider } from './ModelAndProviderContext';

const mocks = vi.hoisted(() => ({
  defaults: {
    providerId: 'local-llama-secure',
    modelId: 'muse-glimmer-1.5-30b-uncensored-q5_k_m-500k-q8',
  },
  profileSwitch: vi.fn(),
  toastError: vi.fn(),
  toastSuccess: vi.fn(),
}));

vi.mock('../acp/managedLocalProfiles', () => ({
  synchronizeLocalProfiles: vi.fn().mockResolvedValue(undefined),
}));

vi.mock('../acp/providers', () => ({
  acpReadDefaults: vi.fn(async () => mocks.defaults),
  acpSaveDefaults: vi.fn().mockResolvedValue(undefined),
  acpSetSessionProviderModel: vi.fn().mockResolvedValue({}),
}));

vi.mock('../toasts', () => ({
  toastError: mocks.toastError,
  toastSuccess: mocks.toastSuccess,
}));

function CurrentSelection() {
  const { currentProvider, currentModel, changeModel } = useModelAndProvider();
  return (
    <>
      <div>{`${currentProvider ?? ''}:${currentModel ?? ''}`}</div>
      <button
        onClick={() =>
          void changeModel(null, {
            provider: GOOSE_SECURE_MODEL_PROVIDER_ID,
            name: GOOSE_SECURE_MODEL_PROFILE_IDS[0],
          })
        }
      >
        Choose Muse
      </button>
    </>
  );
}

function renderProvider() {
  return render(
    <ModelAndProviderProvider>
      <CurrentSelection />
    </ModelAndProviderProvider>,
    { wrapper: IntlTestWrapper }
  );
}

describe('persisted Goose Secure model selection', () => {
  beforeEach(() => {
    mocks.defaults = {
      providerId: GOOSE_SECURE_MODEL_PROVIDER_ID,
      modelId: 'muse-glimmer-1.5-30b-uncensored-q5_k_m-500k-q8',
    };
    mocks.profileSwitch.mockReset().mockResolvedValue({
      profile: mocks.defaults.modelId,
      status: 'ready',
      changed: true,
    });
    mocks.toastError.mockReset();
    mocks.toastSuccess.mockReset();
    Object.assign(window.electron, {
      gooseSecureProfileSwitch: mocks.profileSwitch,
    });
  });

  it.each(GOOSE_SECURE_MODEL_PROFILE_IDS.slice(0, 2))(
    'shows the saved model %s without loading it',
    async (modelId) => {
      mocks.defaults.modelId = modelId;
      renderProvider();
      expect(
        await screen.findByText(`${GOOSE_SECURE_MODEL_PROVIDER_ID}:${modelId}`)
      ).toBeInTheDocument();
      expect(mocks.profileSwitch).not.toHaveBeenCalled();
    }
  );

  it('loads Muse when explicitly selected', async () => {
    mocks.defaults.modelId = GOOSE_SECURE_MODEL_PROFILE_IDS[1];
    renderProvider();
    await screen.findByText(`${GOOSE_SECURE_MODEL_PROVIDER_ID}:${mocks.defaults.modelId}`);
    fireEvent.click(screen.getByRole('button', { name: 'Choose Muse' }));
    await waitFor(() =>
      expect(mocks.profileSwitch).toHaveBeenCalledExactlyOnceWith(GOOSE_SECURE_MODEL_PROFILE_IDS[0])
    );
    expect(
      await screen.findByText(
        `${GOOSE_SECURE_MODEL_PROVIDER_ID}:${GOOSE_SECURE_MODEL_PROFILE_IDS[0]}`
      )
    ).toBeInTheDocument();
  });

  it('does not reload the model when the saved choice is the unload action', async () => {
    mocks.defaults.modelId = GOOSE_SECURE_UNLOAD_PROFILE_ID;
    renderProvider();

    await waitFor(() =>
      expect(
        screen.getByText(`${GOOSE_SECURE_MODEL_PROVIDER_ID}:${GOOSE_SECURE_UNLOAD_PROFILE_ID}`)
      ).toBeInTheDocument()
    );
    expect(mocks.profileSwitch).not.toHaveBeenCalled();
  });

  it('preserves the previous selection if an explicit load fails', async () => {
    mocks.defaults.modelId = GOOSE_SECURE_MODEL_PROFILE_IDS[1];
    mocks.profileSwitch.mockRejectedValueOnce(new Error('runtime unavailable'));
    renderProvider();
    const previous = await screen.findByText(
      `${GOOSE_SECURE_MODEL_PROVIDER_ID}:${mocks.defaults.modelId}`
    );
    fireEvent.click(screen.getByRole('button', { name: 'Choose Muse' }));
    await waitFor(() => expect(mocks.toastError).toHaveBeenCalledOnce());
    expect(previous).toBeInTheDocument();
  });
});
