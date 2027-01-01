// AURVETRA. Only numeric counters and request identity live here, never prompts or output.
export type Consumer = 'main' | 'subagent' | 'side';
export type Policy = { profileId: string } & (
  | { adaptive: boolean }
  | { sessionId: string; role: Consumer; priority: number; fullWindow?: boolean }
);
export type RequestView = {
  id: string;
  sessionId?: string;
  role: Consumer;
  quota: number;
  priority: number;
  fullWindow?: boolean;
  phase: 'waiting' | 'prefill' | 'generating' | 'idle' | 'cancelled' | 'error';
  lane?: number;
  prompt?: number;
  output?: number;
  speed?: number;
  queued: number;
  admitted?: number;
  first?: number;
  released?: number;
};
export type SlotView = { id: number; busy: boolean; limit: number; prompt?: number };
export type InferenceView = {
  profileId: string;
  model: string;
  engine: string;
  version?: string;
  accelerator?: string;
  vision?: boolean;
  configured: number;
  maximum?: number;
  allocation?: import('./inferenceMemory').CacheAllocation;
  quota: number;
  unified: boolean;
  pooled?: boolean;
  pages?: ReturnType<typeof import('./inferenceMemory').lastPageSample>;
  capacity: number;
  active: number;
  waiting: number;
  poolTokens: number;
  reservedTokens: number;
  adaptive: boolean;
  rows: RequestView[];
  slots?: SlotView[];
  note?: string;
};
export const consumerKey = (sessionId: string, role: Consumer) => role + '/' + sessionId;
export class InferenceMonitor {
  adaptive = true;
  private priorities = new Map<string, { priority: number; fullWindow: boolean }>();
  pinned(sessionId?: string) {
    return !!sessionId && this.priorities.get(consumerKey(sessionId, 'main'))?.fullWindow === true;
  }
  private rows = new Map<string, RequestView>();
  policy(action: Policy) {
    if ('adaptive' in action && typeof action.adaptive === 'boolean') {
      this.adaptive = action.adaptive;
      return;
    }
    if (
      !('sessionId' in action) ||
      typeof action.sessionId !== 'string' ||
      !/^[a-zA-Z0-9_-]{1,128}$/.test(action.sessionId) ||
      !['main', 'subagent', 'side'].includes(action.role) ||
      (action.fullWindow !== undefined &&
        (action.role !== 'main' || typeof action.fullWindow !== 'boolean')) ||
      ![0, 1, 2].includes(action.priority)
    )
      throw new Error('Invalid inference priority');
    const key = consumerKey(action.sessionId, action.role);
    if (!this.priorities.has(key) && this.priorities.size >= 512)
      this.priorities.delete(this.priorities.keys().next().value!);
    const fullWindow = action.fullWindow ?? this.priorities.get(key)?.fullWindow ?? false;
    this.priorities.set(key, { priority: action.priority, fullWindow });
    for (const row of this.rows.values())
      if (row.sessionId === action.sessionId && row.role === action.role)
        Object.assign(row, { priority: action.priority, fullWindow });
    return key;
  }
  begin(id: string, sessionId: string | undefined, role: Consumer, quota: number) {
    const key = sessionId ? consumerKey(sessionId, role) : undefined;
    const priority =
      (key ? this.priorities.get(key)?.priority : undefined) ?? (role === 'main' ? 1 : 0);
    const row: RequestView = {
      id,
      sessionId,
      role,
      quota,
      priority,
      fullWindow: role === 'main' && this.pinned(sessionId),
      phase: 'waiting',
      queued: Date.now(),
    };
    this.rows.set(id, row);
    return { key, priority };
  }
  event(id: string, phase: string, data: Record<string, unknown>) {
    const r = this.rows.get(id);
    if (!r) return;
    const now = Date.now();
    if (phase === 'admitted') {
      r.admitted = now;
      r.phase = 'prefill';
      r.lane = Number(data.slot);
      r.quota = Number(data.effectiveLimit);
    }
    if (phase === 'first_output') {
      r.first = now;
      r.phase = 'generating';
    }
    if (phase === 'error' || phase === 'stream_error' || Number(data.httpStatus) >= 400)
      r.phase = 'error';
    if (phase === 'cancelled') r.phase = 'cancelled';
    if (Number.isSafeInteger(data.promptTokens)) r.prompt = Number(data.promptTokens);
    if (Number.isSafeInteger(data.outputTokens)) r.output = Number(data.outputTokens);
    if (typeof data.speed === 'number' && Number.isFinite(data.speed) && data.speed > 0)
      r.speed = data.speed;
    if (phase === 'released') {
      if (r.phase !== 'cancelled' && r.phase !== 'error') r.phase = 'idle';
      r.released = now;
      const finished = [...this.rows.values()].filter((v) => v.released !== undefined);
      for (const v of finished)
        if (v !== r && r.sessionId && v.sessionId === r.sessionId && v.role === r.role)
          this.rows.delete(v.id);
      const idle = finished
        .filter((v) => this.rows.has(v.id))
        .sort((a, b) => a.released! - b.released!);
      while (idle.length > 32) this.rows.delete(idle.shift()!.id);
    }
  }
  list() {
    return [...this.rows.values()].sort(
      (a, b) => Number(!!a.released) - Number(!!b.released) || b.queued - a.queued
    );
  }
}
