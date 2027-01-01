// AURVETRA. A logical quota without engine evidence is never a physical pool.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cacheAllocation } from './inferenceMemory';
import { poolPlan, poolEnv, verifyPool, strataReservation } from './strataPool';
import { GgufKvScheduler } from './ggufKvScheduler';
import type { GgufProfile, StrataOptions } from './ggufTypes';

const profile = { context: 131072, parallel: 4, strataPool: 262144 } as GgufProfile;
const options = { version: '0.1.99', qwen: true, pagedPool: true } as StrataOptions;
const endpoint = { url: 'http://127.0.0.1:12345', key: 'test' };
const qsa =
  'strata generate: STRATA_SHARED_KV_POOL=1 (STRATA_PREFIX_COW=1): CUDA0 shared KV pool 262144 cells (65536 pages, 2640.00 MiB) across main + 4 slots (per-slot 0.11 GiB vs private 0.44 GiB)';
const mtp =
  'strata mtp: STRATA_MTP_PREFIX_CASCADE=1 active (shared 1-layer KV pool 264.0 MiB, 262144 cells, cascade attention enabled)';
afterEach(() => vi.unstubAllGlobals());
describe('Strata physical pool', () => {
  it('keeps old profiles and serial launches unchanged', () => {
    expect(poolPlan({ ...profile, strataPool: undefined }, options)).toBeUndefined();
    expect(poolPlan({ ...profile, parallel: 1 }, options)).toBeUndefined();
  });
  it.each([
    { strataPool: 65536 },
    { strataPool: 131073 },
    { strataPool: 524352 },
    { strataMinimum: 131136 },
    { strataMinimum: -64 },
    { cacheK: 'f16' as const },
  ])('rejects unsafe layout %j', (v) => {
    expect(() => poolPlan({ ...profile, ...v }, options)).toThrow();
  });
  it('rejects unknown runtime and unconfirmed state', () => {
    expect(() => poolPlan(profile, { ...options, version: 'future' })).toThrow();
    for (const log of [
      '',
      qsa,
      qsa.replace('COW=1', 'COW=0') + '\n' + mtp,
      qsa.replace('65536', '30000') + '\n' + mtp,
    ])
      expect(() => verifyPool(cacheAllocation(log), 262144, 4, false, 'mtp')).toThrow();
  });
  it('requires one shared MTP layer as well as the target', () => {
    const allocation = cacheAllocation(qsa + '\n' + mtp);
    verifyPool(allocation, 262144, 4, false, 'mtp');
    expect(allocation).toMatchObject({ globalVramMiB: 2640, globalRamMiB: 0, mtpMiB: 264 });
    expect(() => verifyPool(allocation, 262144, 2, false, 'mtp')).toThrow();
    expect(poolEnv(262144, false, 'dflash2').STRATA_MTP_PREFIX_CASCADE).toBe('0');
  });
  it('checks the actual Muse page count including host placement', () => {
    const allocation = cacheAllocation(
      '[aurvetra] global_kv cells=262144 vram=1048576 ram=2097152 page=64\n[glimmer] ready: arch=ampere paged_pages=4096 tp=0'
    );
    verifyPool(allocation, 262144, 4, true, 'dflash2');
    expect(allocation.globalRamMiB).toBe(2);
    expect(() =>
      verifyPool({ ...allocation, glimmerPages: 5000 }, 262144, 4, true, 'dflash2')
    ).toThrow();
  });
  const payload = {
    messages: [
      {
        role: 'user',
        content: [{ type: 'image_url', image_url: { url: 'data:image/png;base64,AA==' } }],
      },
    ],
    max_tokens: 100,
  };
  const run = (req: Record<string, unknown> = payload, signal = new AbortController().signal) =>
    strataReservation(endpoint, req, 131072, poolPlan(profile, options)!, signal);
  it('reserves native Glimmer image rows in addition to template ids', async () => {
    const count = (rows: number) =>
      vi.stubGlobal('fetch', async () =>
        Response.json({
          count: 158,
          max_model_len: 131072,
          tokens: Array(158).fill(2),
          image_rows: rows,
        })
      );
    count(129);
    const plan = poolPlan(profile, { ...options, muse: true, qwen: false })!;
    expect(
      await strataReservation(endpoint, payload, 131072, plan, new AbortController().signal)
    ).toEqual({ budget: 512, prompt: 287 });
    count(-1);
    expect((await run()).budget).toBe(131072);
  });
  it('counts the full multimodal request and rounds up output and speculation', async () => {
    const f = vi.fn(async () =>
      Response.json({ count: 250, max_model_len: 131072, tokens: Array(250).fill(2) })
    );
    vi.stubGlobal('fetch', f);
    expect(await run()).toEqual({ budget: 364, prompt: 250 });
    expect(f).toHaveBeenCalledWith(
      endpoint.url + '/tokenize',
      expect.objectContaining({ body: JSON.stringify(payload) })
    );
    expect((await run({ ...payload, max_completion_tokens: 1000 })).budget).toBe(1264);
  });
  it('reserves a full window for unknown, unbounded and failed tokenization', async () => {
    vi.stubGlobal('fetch', async () => Response.json({ count: 1, tokens: [] }));
    for (const value of [payload, { messages: [] }, { ...payload, max_tokens: -1 }])
      expect((await run(value)).budget).toBe(131072);
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal('fetch', async () => {
      throw new Error('abort');
    });
    await expect(run(payload, controller.signal)).rejects.toMatchObject({ name: 'AbortError' });
  });
  it('returns asymmetric reservations independently without disturbing active requests', async () => {
    const q = new GgufKvScheduler();
    q.configure(4, 524288, true, true);
    const signal = new AbortController().signal;
    for (let i = 0; i < 100; i++) {
      const leases = await Promise.all(
        [256, 128, 96, 32].map((k, j) => q.acquire(k * 1024, j !== 1, signal))
      );
      const waiting = q.acquire(128 * 1024, true, signal);
      expect(q.snapshot().waiting).toBe(1);
      leases[1].release();
      (await waiting).release();
      expect(q.snapshot().active).toBe(3);
      leases.forEach((l) => l.release());
      expect(q.snapshot().reservedTokens).toBe(0);
    }
  });
});

it('uses the latest allocator sample, separating pending and returned pages', async () => {
  const { lastPageSample } = await import('./inferenceMemory');
  const log =
    '[aurvetra] pages retire used=170 pending=2 peak=170 alloc=443 free=273 evict=0\n[aurvetra] pages admit used=168 pending=0 peak=170 alloc=443 free=275 evict=0\n';
  expect(lastPageSample(log, 512)).toMatchObject({
    event: 'admit',
    used: 168,
    pending: 0,
    peak: 170,
    freed: 275,
  });
  expect(lastPageSample(log, 128)).toBeUndefined();
});

it('keeps opt-in and explicit memory constraints separate', () => {
  expect(() => poolPlan({ ...profile, strataResident: 65536 }, options)).toThrow();
  expect(() => poolPlan({ ...profile, strataDefaultOutput: 0 }, options)).toThrow();
  expect(poolPlan({ ...profile, strataDefaultOutput: 2048 }, options)?.fallback).toBe(2048);
  expect(poolPlan(profile, options)?.fallback).toBeUndefined();
});

it.skipIf(!process.env.STRATA_POOL_PROFILES)(
  'builds separate stock and pooled launches without editing the source profiles',
  async () => {
    const { mkdtemp, readFile, rm } = await import('node:fs/promises');
    const { tmpdir } = await import('node:os');
    const { join } = await import('node:path');
    const { createStrataLaunch } = await import('./strataRuntime');
    const hardware = await import('./contextDiscovery/contextHardware');
    const spy = vi.spyOn(hardware, 'getHardwareStats').mockResolvedValue({
      ramTotalBytes: 64 * 1024 ** 3,
      ramUsedBytes: 8 * 1024 ** 3,
      vramTotalBytes: 24 * 1024 ** 3,
      vramAvailableBytes: 23 * 1024 ** 3,
      vramUsedBytes: 1024 ** 3,
      gpuUtilization: 0,
      available: true,
    });
    const root = await mkdtemp(join(tmpdir(), 'aurvetra-pool-'));
    try {
      for (const muse of [true, false]) {
        const model = join(
          process.env.STRATA_POOL_PROFILES!,
          muse ? 'muse-q5-dflash2.json' : 'qwen4-35b-q6.json'
        );
        const original = await readFile(model, 'utf8');
        for (const acceleration of (muse ? ['dflash2', 'off'] : ['mtp', 'dflash2', 'off']) as Array<
          'mtp' | 'off' | 'dflash2'
        >) {
          const launch = await createStrataLaunch(
            { ...profile, model, acceleration, visionEnabled: true },
            18815,
            'test',
            root,
            join(root, 'run.log')
          );
          try {
            const cfg = JSON.parse(await readFile(launch.args.at(-1)!, 'utf8'));
            expect(cfg.parallel).toBe(4);
            expect(cfg.env).toEqual(poolEnv(262144, muse, acceleration));
            expect(launch.vision).toBe(true);
            if (muse) {
              expect(cfg.exe).toContain('/aurvetra-kv/');
              expect(launch.args[0]).toContain('/aurvetra-kv/0.1.99/control/strata.py');
            } else {
              expect(cfg.args[cfg.args.indexOf('--kv-resident') + 1]).toBe('0');
              if (acceleration === 'off') {
                expect(cfg.args).not.toContain('--mtp');
                expect(cfg.args[cfg.args.indexOf('--spec') + 1]).toBe('2');
              }
            }
          } finally {
            await launch.cleanup();
          }
        }
        expect(await readFile(model, 'utf8')).toBe(original);
      }
    } finally {
      spy.mockRestore();
      await rm(root, { recursive: true, force: true });
    }
  }
);
