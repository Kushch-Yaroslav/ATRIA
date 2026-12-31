// Modified by AURVETRA for managed inference concurrency and Side Chat.
// Local AI Desktop: capacity reservations and safe numerical admission diagnostics.
export class GgufContextBudgetError extends Error {
  constructor(
    readonly effectiveLimit: number,
    readonly promptTokens: number
  ) {
    super(
      `GGUF:contextExceeded: effective limit: ${effectiveLimit}, templated prompt: ${promptTokens}, required output headroom: 1`
    );
  }
}

/** Reservations cover prompt + maximum generation, not just occupied KV tokens. */
export class GgufKvScheduler {
  private slots = 1;
  private dedicated = false;
  private adaptive = false;
  private interchangeable = false;
  setAdaptive(enabled: boolean) {
    this.adaptive = enabled;
    this.drain();
  }
  prioritize(key: string, priority: number) {
    for (const entry of this.waiting) if (entry.key === key) entry.priority = priority;
    this.drain();
  }
  private quarantined = new Set<number>();
  quarantine(slot: number) {
    this.quarantined.add(slot);
    this.drain();
  }
  private tokens = 1;
  private used = new Map<number, number>();
  private waiting: Array<{
    budget: number;
    main: boolean;
    signal: AbortSignal;
    priority: number;
    key?: string;
    skips: number;
    spill?: number;
    resolve: (lease: { budget: number; slot: number; release: () => void }) => void;
    reject: (error: Error) => void;
    abort: () => void;
  }> = [];

  configure(slots: number, tokens: number, dedicated = false, interchangeable = false) {
    if (!Number.isSafeInteger(slots) || slots < 1 || !Number.isSafeInteger(tokens) || tokens < 1)
      throw new RangeError('Invalid KV capacity');
    this.dedicated = dedicated && slots > 1;
    this.quarantined.clear();
    this.interchangeable = interchangeable;
    this.adaptive = true;
    this.slots = slots;
    this.tokens = tokens;
    this.waiting = this.waiting.filter((waiter) => {
      if (waiter.budget <= tokens) return true;
      waiter.signal.removeEventListener('abort', waiter.abort);
      waiter.reject(new Error('GGUF:serverError: runtime KV capacity changed while waiting'));
      return false;
    });
    this.drain();
  }

  acquire(
    budget: number,
    main: boolean,
    signal: AbortSignal,
    options: { key?: string; priority?: number; spill?: number } = {}
  ): Promise<{ budget: number; slot: number; release: () => void }> {
    signal.throwIfAborted();
    if (!Number.isSafeInteger(budget) || budget < 1 || budget > this.tokens)
      return Promise.reject(new Error('GGUF:contextExceeded: reservation exceeds KV pool'));
    return new Promise((resolve, reject) => {
      const spill = options.spill;
      if (
        spill !== undefined &&
        (!main || !Number.isSafeInteger(spill) || spill < 1 || spill > budget)
      ) {
        reject(new RangeError('Invalid secondary reservation'));
        return;
      }
      const waiter = {
        budget,
        main,
        signal,
        resolve,
        reject,
        spill,
        key: options.key,
        priority: options.priority ?? (main ? 1 : 0),
        skips: 0,
        abort: () => {},
      };
      waiter.abort = () => {
        this.waiting = this.waiting.filter((entry) => entry !== waiter);
        reject(new DOMException('Cancelled while waiting for KV capacity', 'AbortError'));
        this.drain();
      };
      signal.addEventListener('abort', waiter.abort, { once: true });
      this.waiting.push(waiter);
      this.drain();
    });
  }

  snapshot() {
    return {
      capacity: this.slots,
      active: this.used.size,
      waiting: this.waiting.length,
      reservedTokens: [...this.used.values()].reduce((a, b) => a + b, 0),
      poolTokens: this.tokens,
    };
  }

  private drain() {
    // Age eligible waiters by admissions. After three bypasses they outrank any new request.
    while (this.waiting.length && this.used.size < this.slots) {
      if (this.dedicated && this.quarantined.size >= this.slots - 1) {
        this.waiting = this.waiting.filter((entry) => {
          if (entry.main) return true;
          entry.signal.removeEventListener('abort', entry.abort);
          entry.reject(new Error('GGUF:kvCleanupFailed: reload to restore auxiliary slots'));
          return false;
        });
        if (!this.waiting.length) return;
      }
      const free = Array.from({ length: this.slots }, (_, slot) => slot).filter(
        (slot) => !this.used.has(slot) && !this.quarantined.has(slot)
      );
      const shared = !this.dedicated || (this.interchangeable && this.adaptive);
      const eligible = this.waiting.flatMap((entry, index) => {
        const slot = free.find(
          (id) =>
            shared ||
            (entry.main ? id === 0 || (this.adaptive && entry.spill !== undefined) : id !== 0)
        );
        if (slot === undefined) return [];
        const budget = slot && !shared && entry.spill ? entry.spill : entry.budget;
        return [{ entry, index, slot, budget, rank: entry.skips >= 3 ? Infinity : entry.priority }];
      });
      if (!eligible.length) break;
      const {
        entry: next,
        index,
        slot,
        budget,
      } = eligible.reduce((a, b) => (b.rank > a.rank ? b : a));
      // Do not let smaller reservations perpetually bypass a full-window request.
      if (budget > this.tokens - this.snapshot().reservedTokens) break;
      for (const { entry } of eligible) if (entry !== next) entry.skips++;
      this.waiting.splice(index, 1);
      next.signal.removeEventListener('abort', next.abort);
      if (next.signal.aborted) {
        next.reject(new DOMException('Cancelled', 'AbortError'));
        continue;
      }
      this.used.set(slot, budget);
      let released = false;
      next.resolve({
        budget,
        slot,
        release: () => {
          if (released) return;
          released = true;
          this.used.delete(slot);
          this.drain();
        },
      });
    }
  }
}

/** llama-server enforces the output half through max_tokens; no per-request n_ctx exists. */
export function boundGgufGeneration(
  payload: Record<string, unknown>,
  promptTokens: number,
  budget: number
) {
  if (!Number.isSafeInteger(promptTokens) || promptTokens < 0 || promptTokens + 1 >= budget)
    throw new GgufContextBudgetError(budget, promptTokens);
  if (payload.n !== undefined && payload.n !== 1)
    throw new Error('GGUF:unsupportedBudget: multiple completions require separate reservations');
  const requested = payload.max_completion_tokens ?? payload.max_tokens ?? payload.n_predict;
  if (
    requested !== undefined &&
    (!Number.isSafeInteger(requested) || ((requested as number) < 1 && requested !== -1))
  )
    throw new Error('GGUF:unsupportedBudget: invalid output limit');
  const maxTokens = Math.min(
    typeof requested === 'number' && requested > 0 ? requested : budget,
    budget - promptTokens - 1
  );
  const result = { ...payload, max_tokens: maxTokens, n_predict: maxTokens, cache_prompt: false };
  delete (result as Record<string, unknown>).max_completion_tokens;
  // Prevent caller-selected slots, context shifting or speculative fan-out from bypassing admission.
  delete (result as Record<string, unknown>).id_slot;
  return result;
}
