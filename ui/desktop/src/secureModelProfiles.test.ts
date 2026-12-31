import { describe, expect, it } from 'vitest';
import {
  GOOSE_SECURE_MODEL_LABELS,
  GOOSE_SECURE_MODEL_PROFILE_IDS,
  isGooseSecureModelProfileId,
  secureContextChoices,
  secureProfileEngine,
} from './secureModelProfiles';

describe('fixed Goose Secure model profiles', () => {
  it('offers two reviewed context sizes for each engine', () => {
    expect(GOOSE_SECURE_MODEL_PROFILE_IDS).toEqual([
      'muse-glimmer-1.5-30b-uncensored-q5_k_m-500k-q8',
      'qwen4-35b-a3b-uncensored-ad-q6_k-512k-q8',
      'goose-secure-unload-model',
      'muse-glimmer-1.5-30b-uncensored-q5_k_m-256k-q8',
      'qwen4-35b-a3b-uncensored-ad-q6_k-256k-q8',
    ]);
    expect(GOOSE_SECURE_MODEL_LABELS[GOOSE_SECURE_MODEL_PROFILE_IDS[0]]).toContain('Muse-Glimmer');
    expect(GOOSE_SECURE_MODEL_LABELS[GOOSE_SECURE_MODEL_PROFILE_IDS[1]]).toContain('Qwen4.0');
    expect(GOOSE_SECURE_MODEL_LABELS[GOOSE_SECURE_MODEL_PROFILE_IDS[2]]).toContain('Выгрузить');
    expect(secureContextChoices(GOOSE_SECURE_MODEL_PROFILE_IDS[0]).map(({ tokens }) => tokens))
      .toEqual([262144, 512000]);
    expect(secureContextChoices(GOOSE_SECURE_MODEL_PROFILE_IDS[1]).map(({ tokens }) => tokens))
      .toEqual([262144, 524288]);
    expect(secureProfileEngine(GOOSE_SECURE_MODEL_PROFILE_IDS[3])).toBe('llama');
    expect(secureProfileEngine(GOOSE_SECURE_MODEL_PROFILE_IDS[4])).toBe('strata');
  });

  it('rejects file paths, retired IDs, and unknown IDs at the renderer boundary', () => {
    expect(isGooseSecureModelProfileId(GOOSE_SECURE_MODEL_PROFILE_IDS[0])).toBe(true);
    expect(isGooseSecureModelProfileId(GOOSE_SECURE_MODEL_PROFILE_IDS[1])).toBe(true);
    expect(isGooseSecureModelProfileId('/tmp/model.gguf')).toBe(false);
    expect(isGooseSecureModelProfileId('../arbitrary')).toBe(false);
    expect(isGooseSecureModelProfileId(null)).toBe(false);
    // Retired identifiers from the pre-2026-12-22 catalogs are no longer
    // accepted by the guest main process or the host proxy.
    expect(isGooseSecureModelProfileId('qwen3.8-27b-q4_K_M')).toBe(false);
    expect(isGooseSecureModelProfileId('qwen3.6-35b-a3b-uncensored-64k-vision')).toBe(false);
    expect(isGooseSecureModelProfileId('inkling-2-mini-uncensored-ad-q4_k-110k-q8')).toBe(false);
    expect(isGooseSecureModelProfileId('claude-glimmer-1.5-30b-q5_k_m-uncensored-512k-q8')).toBe(
      false
    );
    expect(isGooseSecureModelProfileId('qwen4-35b-a3b-uncensored-ad-iq4_xs-512k-q8')).toBe(false);
  });
});
