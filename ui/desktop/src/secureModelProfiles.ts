// Modified for Local AI Desktop: fixed Goose Secure profiles and compatibility aliases.
// These IDs are safe to send to the guest's
// loopback-only profile bridge; no filesystem path or llama.cpp argument is
// accepted from the renderer.
export const GOOSE_SECURE_MODEL_PROVIDER_ID = 'local-llama-secure';
export const GOOSE_SECURE_UNLOAD_PROFILE_ID = 'goose-secure-unload-model';
const MUSE_500K = 'muse-glimmer-1.5-30b-uncensored-q5_k_m-500k-q8';
const MUSE_256K = 'muse-glimmer-1.5-30b-uncensored-q5_k_m-256k-q8';
const QWEN_512K = 'qwen4-35b-a3b-uncensored-ad-q6_k-512k-q8';
const QWEN_256K = 'qwen4-35b-a3b-uncensored-ad-q6_k-256k-q8';

// The Goose Secure workstation serves exactly these fixed host-side profiles
// through the authenticated VSOCK bridge: Muse-Glimmer 1.5 30B (500K context,
// Q8_0 KV cache) and Qwen4.0 35B A3B Q6_K (512K context, Q8 KV cache, STRATA
// runtime). Each model also has a smaller 256K variant in session settings.
export const GOOSE_SECURE_MODEL_PROFILE_IDS = [
  MUSE_500K,
  QWEN_512K,
  GOOSE_SECURE_UNLOAD_PROFILE_ID,
  MUSE_256K,
  QWEN_256K,
] as const;

export const GOOSE_SECURE_MODEL_LABELS: Record<
  (typeof GOOSE_SECURE_MODEL_PROFILE_IDS)[number],
  string
> = {
  [MUSE_500K]: 'Muse-Glimmer 1.5 30B Uncensored · 500K · Q8_0 KV',
  [MUSE_256K]: 'Muse-Glimmer 1.5 30B Uncensored · 256K · Q8_0 KV',
  [QWEN_512K]: 'Qwen4.0 35B Q6_K Uncensored · 512K · Q8 KV · STRATA',
  [QWEN_256K]: 'Qwen4.0 35B Q6_K Uncensored · 256K · Q8 KV · STRATA',
  [GOOSE_SECURE_UNLOAD_PROFILE_ID]: 'Выгрузить модель · освободить VRAM',
};

export type GooseSecureModelProfileId = (typeof GOOSE_SECURE_MODEL_PROFILE_IDS)[number];

export function secureContextChoices(model: string): { name: GooseSecureModelProfileId; tokens: number }[] {
  if (model === MUSE_500K || model === MUSE_256K)
    return [{ name: MUSE_256K, tokens: 262144 }, { name: MUSE_500K, tokens: 512000 }];
  if (model === QWEN_512K || model === QWEN_256K)
    return [{ name: QWEN_256K, tokens: 262144 }, { name: QWEN_512K, tokens: 524288 }];
  return [];
}

export function isSecureContextVariant(model: string) {
  return model === MUSE_256K || model === QWEN_256K;
}

export function secureProfileEngine(model: string | null | undefined) {
  if (model === MUSE_500K || model === MUSE_256K) return 'llama';
  if (model === QWEN_512K || model === QWEN_256K) return 'strata';
  return undefined;
}

// Legacy identifiers that an older catalog or a saved session may still carry.
// Each alias resolves to the canonical profile that replaced it, and the model
// picker hides aliases so only canonical profiles stay selectable. The alias
// map is intentionally empty for the current generation: every pre-2026-12-22
// identifier (Qwen3.6/Qwen3.8/Inkling and the Claude
// Glimmer rename candidate) is gone from both the host runtime and the guest
// catalog, so a stale saved selection is skipped at startup instead of being
// remapped.
const GOOSE_SECURE_PROFILE_ALIASES: Partial<
  Record<GooseSecureModelProfileId, GooseSecureModelProfileId>
> = {};

export function isGooseSecureModelProfileId(value: unknown): value is GooseSecureModelProfileId {
  return (
    typeof value === 'string' &&
    (GOOSE_SECURE_MODEL_PROFILE_IDS as readonly string[]).includes(value)
  );
}

export function canonicalGooseSecureModelProfileId(
  value: unknown
): GooseSecureModelProfileId | null {
  if (!isGooseSecureModelProfileId(value)) return null;
  return GOOSE_SECURE_PROFILE_ALIASES[value] ?? value;
}

export function isLegacyGooseSecureModelProfileId(value: string): boolean {
  return Object.prototype.hasOwnProperty.call(GOOSE_SECURE_PROFILE_ALIASES, value);
}
