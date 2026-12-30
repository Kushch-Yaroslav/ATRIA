// AURVETRA. Session prompt settings do not select an inference transport.
import { renderHook, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { useSideChatAvailability } from './useSideChatAvailability';
import {
  GOOSE_SECURE_MODEL_PROVIDER_ID,
  GOOSE_SECURE_MODEL_PROFILE_IDS,
} from '../secureModelProfiles';

const original = window.electron;
afterEach(() => {
  window.electron = original;
});

it('recognizes both fixed guest models without consulting local weights', () => {
  const ggufList = vi.fn();
  window.electron = { ...original, sideChat: vi.fn(), ggufList };
  const { result, rerender } = renderHook(
    (model: string) => useSideChatAvailability(GOOSE_SECURE_MODEL_PROVIDER_ID, model),
    { initialProps: String(GOOSE_SECURE_MODEL_PROFILE_IDS[0]) }
  );
  expect(result.current).toBe(true);
  rerender(GOOSE_SECURE_MODEL_PROFILE_IDS[1]);
  expect(result.current).toBe(true);
  rerender(GOOSE_SECURE_MODEL_PROFILE_IDS[2]);
  expect(result.current).toBe(false);
  expect(ggufList).not.toHaveBeenCalled();
});

it('allows managed llama and Strata but excludes a direct-path loader and cloud', async () => {
  window.electron = {
    ...original,
    sideChat: vi.fn(),
    ggufList: vi
      .fn()
      .mockResolvedValue([
        { profile: { providerId: 'llama', backend: 'external' } },
        { profile: { providerId: 'qwen', backend: 'external', engine: 'strata' } },
        { profile: { providerId: 'direct', backend: 'native' } },
      ]),
  };
  const { result, rerender } = renderHook(
    (provider: string) => useSideChatAvailability(provider, 'local-gguf'),
    { initialProps: 'llama' }
  );
  await waitFor(() => expect(result.current).toBe(true));
  rerender('qwen');
  expect(result.current).toBe(true);
  rerender('direct');
  expect(result.current).toBe(false);
  rerender('cloud');
  expect(result.current).toBe(false);
});
