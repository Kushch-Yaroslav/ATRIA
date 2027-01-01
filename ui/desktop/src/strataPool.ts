// AURVETRA. Physical pooling is opt-in and requires evidence from this engine run.
import type { GgufProfile, StrataOptions, StrataMode } from './ggufTypes';
import type { CacheAllocation } from './inferenceMemory';
import { GgufContextBudgetError } from './ggufKvScheduler';

export const poolVersion = '0.1.99';
export function poolPlan(profile: GgufProfile, options: StrataOptions) {
  const cells = profile.strataPool;
  if (cells === undefined || (profile.parallel ?? 1) === 1) return;
  const minimum = profile.strataMinimum ?? 0;
  const window = profile.context;
  const fallback = profile.strataDefaultOutput;
  if (
    !options.pagedPool ||
    options.version !== poolVersion ||
    (fallback !== undefined &&
      (!Number.isSafeInteger(fallback) || fallback < 1 || fallback > window - 8)) ||
    (options.qwen && profile.strataResident !== undefined && profile.strataResident < cells) ||
    profile.cacheK === 'f16' ||
    !Number.isSafeInteger(cells) ||
    cells % 64 ||
    !Number.isSafeInteger(window) ||
    window < 4096 ||
    window % 64 ||
    cells < window ||
    cells > Math.min(1048576, window * profile.parallel!) ||
    !Number.isSafeInteger(minimum) ||
    minimum < 0 ||
    minimum > window ||
    minimum % 64
  )
    throw new Error(
      'Strata: shared KV requires supported INT8/Q8 runtime, aligned window ≤ pool ≤ total slot capacity and minimum ≤ window'
    );
  return { cells, minimum, fallback, page: options.muse ? 64 : 4 };
}

export function poolEnv(cells: number, muse: boolean, mode: StrataMode): Record<string, string> {
  if (muse) return { AURVETRA_GLIMMER_KV_CELLS: String(cells) };
  return {
    STRATA_KV_AUTO_RESIDENT: '0',
    STRATA_SHARED_KV_POOL: '1',
    STRATA_SHARED_KV_CELLS: String(cells),
    STRATA_SLOT_KV_ELASTIC: '0',
    STRATA_PREFIX_COW: '1',
    STRATA_MTP_PREFIX_CASCADE: mode === 'mtp' ? '1' : '0',
    STRATA_MTP_SHARED_KV_CELLS: String(cells),
  };
}

export function verifyPool(
  allocation: CacheAllocation | undefined,
  cells: number,
  slots: number,
  muse: boolean,
  mode: StrataMode
) {
  if (
    !allocation ||
    allocation.globalCells !== cells ||
    allocation.pinnedGiB !== undefined ||
    (muse ? allocation.glimmerPages !== cells / 64 : allocation.qsaSlots !== slots) ||
    (!muse && mode === 'mtp' && allocation.mtpCells !== cells)
  )
    throw new Error(
      'Strata: physical KV pool was not confirmed. Disable shared KV or reduce the pool and reload.'
    );
}

// Ask the same OpenAI renderer as /chat/completions, including tools, reasoning and
// expanded image tokens. The API returns the full token array. Retain only its count.
export async function strataReservation(
  endpoint: { url: string; key: string },
  payload: Record<string, unknown>,
  limit: number,
  pool: NonNullable<ReturnType<typeof poolPlan>>,
  signal: AbortSignal
) {
  const output = payload.max_completion_tokens ?? payload.max_tokens;
  const full = { budget: limit, prompt: undefined };
  if (
    typeof output !== 'number' ||
    !Number.isSafeInteger(output) ||
    output < 1 ||
    output >= limit ||
    'prompt' in payload ||
    'content' in payload ||
    payload.strata_mcp ||
    !Array.isArray(payload.messages)
  )
    return full;
  try {
    const response = await fetch(endpoint.url + '/tokenize', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + endpoint.key, 'Content-Type': 'application/json' },
      signal: AbortSignal.any([signal, AbortSignal.timeout(30000)]),
      body: JSON.stringify(payload),
    });
    if (!response.ok) {
      await response.body?.cancel();
      return full;
    }
    const {
      count: textCount,
      image_rows: imageRows = 0,
      max_model_len,
      tokens,
    } = await response.json();
    if (
      max_model_len !== limit ||
      !Number.isSafeInteger(textCount) ||
      textCount < 1 ||
      !Number.isSafeInteger(imageRows) ||
      imageRows < 0 ||
      imageRows > limit ||
      !Array.isArray(tokens) ||
      tokens.length !== textCount
    )
      return full;
    const count = textCount + imageRows;
    if (count + 8 >= limit) throw new GgufContextBudgetError(limit, count);
    // CTX_SLACK=8. Include a page for speculative writes / last-page CoW.
    const budget = Math.ceil((count + output + 8) / pool.page) * pool.page + pool.page;
    return { budget: Math.min(limit, Math.max(budget, pool.minimum)), prompt: count as number };
  } catch (error) {
    signal.throwIfAborted();
    if (error instanceof GgufContextBudgetError) throw error;
    return full;
  }
}
