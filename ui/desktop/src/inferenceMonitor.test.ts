// AURVETRA
import { it, expect } from 'vitest';
import { InferenceMonitor } from './inferenceMonitor';
import { ManagedSseObservation } from './managedSseObservation';
import { GgufKvScheduler } from './ggufKvScheduler';
const signal = new AbortController().signal;
it('shares equal windows and switches policy only at admission', async () => {
  const q = new GgufKvScheduler();
  q.configure(2, 16384, true, true);
  const first = await q.acquire(8192, true, signal);
  const second = await q.acquire(8192, true, signal);
  expect(second.slot).toBe(1);
  q.setAdaptive(false);
  const pending = q.acquire(8192, true, signal);
  second.release();
  expect(q.snapshot()).toMatchObject({ active: 1, waiting: 1, reservedTokens: 8192 });
  q.setAdaptive(true);
  (await pending).release();
  first.release();
  expect(q.snapshot().reservedTokens).toBe(0);
});
it('uses only verified small reservations beside a protected primary', async () => {
  const q = new GgufKvScheduler();
  q.configure(2, 12288, true);
  const first = await q.acquire(8192, true, signal);
  const next = q.acquire(8192, true, signal);
  const bounded = await q.acquire(8192, true, signal, { spill: 512 });
  expect(bounded).toMatchObject({ slot: 1, budget: 512 });
  expect(q.snapshot()).toMatchObject({ waiting: 1, reservedTokens: 8704 });
  first.release();
  expect((await next).budget).toBe(8192);
  bounded.release();
});
it('bounds priority bypass and cancels one queued request', async () => {
  const q = new GgufKvScheduler();
  q.configure(1, 100);
  const first = await q.acquire(100, true, signal);
  const bg = q.acquire(10, false, signal);
  const stop = new AbortController();
  const removed = q.acquire(10, false, stop.signal);
  const mains = Array.from({ length: 4 }, () => q.acquire(100, true, signal));
  stop.abort();
  await expect(removed).rejects.toMatchObject({ name: 'AbortError' });
  first.release();
  for (const job of mains.slice(0, 3)) (await job).release();
  (await bg).release();
  (await mains[3]).release();
  expect(q.snapshot().active).toBe(0);
});
it('isolates roles, collects only numeric usage and evicts idle rows', () => {
  const m = new InferenceMonitor();
  m.policy({ profileId: 'p', role: 'side', sessionId: 's', priority: 2 });
  expect(m.begin('a', 's', 'main', 2048).priority).toBe(1);
  expect(m.begin('b', 's', 'side', 1024).priority).toBe(2);
  const obs = new ManagedSseObservation();
  for (const event of obs.feed(
    Buffer.from(
      'data: {"usage":{"prompt_tokens":370,"completion_tokens":11,"secret":"private"},"timings":{"predicted_per_second":27.6}}\n'
    )
  )) {
    m.event('a', String(event.phase), event);
  }
  expect(m.list().find((r) => r.id === 'a')).toMatchObject({
    prompt: 370,
    output: 11,
    speed: 27.6,
  });
  expect(JSON.stringify(m.list())).not.toContain('private');
  for (let i = 0; i < 60; i++) {
    m.begin(String(i), String(i), 'main', 2048);
    m.event(String(i), 'released', {});
  }
  expect(m.list()).toHaveLength(34);
});

it('preserves an explicit full window when reprioritising that chat', () => {
  const m = new InferenceMonitor();
  m.policy({ profileId: 'llama', role: 'main', sessionId: 'test', priority: 1, fullWindow: true });
  m.policy({ profileId: 'llama', role: 'main', sessionId: 'test', priority: 2 });
  expect(m.pinned('test')).toBe(true);
  expect(m.pinned('other')).toBe(false);
  expect(m.begin('a', 'test', 'main', 1000).priority).toBe(2);
  expect(m.list()[0].fullWindow).toBe(true);
});

import { cacheAllocation } from './inferenceMemory';
it('keeps measured buffer sizes separate from slot state and pinned RAM', () => {
  expect(
    cacheAllocation(
      'strata generate: KV streaming: 65536 of 131072 cells per QSA layer in VRAM, the K/V in 1.29 GiB of pinned RAM\nstrata generate: --batch (STRATA_SLOT_SLIM=1): 2 slim slot sessions on CUDA0 (887.5 MiB each vs 927.1 MiB full)'
    )
  ).toEqual({ residentCells: 65536, perSlotMiB: 887.5, pinnedGiB: 1.29 });
  expect(
    cacheAllocation('CPU KV buffer size = 4.00 MiB\nCUDA0 KV buffer size = 128.00 MiB')
  ).toEqual({ buffersMiB: 132 });
  expect(
    cacheAllocation(
      '[glimmer] ready: arch=ampere kv_global=q8_0(res=10/13,host_mib=816.0,hm=0) ctx=524288 swa_ring=4096 draft=1'
    )
  ).toEqual({ hostGlobalMiB: 816, swaRing: 4096 });
  expect(cacheAllocation('private chat')).toEqual({});
});
