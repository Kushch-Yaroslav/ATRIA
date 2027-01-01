// AURVETRA. Ignore old runs, prompts, paths and any values without explicit units.
import fs from 'node:fs/promises';

export type CacheAllocation = {
  globalCells?: number;
  globalVramMiB?: number;
  globalRamMiB?: number;
  glimmerPages?: number;
  qsaSlots?: number;
  mtpCells?: number;
  mtpMiB?: number;
  pinnedGiB?: number;
  residentCells?: number;
  perSlotMiB?: number;
  buffersMiB?: number;
  swaRing?: number;
  hostGlobalMiB?: number;
};
export function cacheAllocation(log: string): CacheAllocation {
  const result: CacheAllocation = {};
  const pages = log.match(/^\[glimmer\] ready: .*? paged_pages=(\d+) /m);
  if (pages && Number(pages[1])) result.glimmerPages = Number(pages[1]);
  const pool = log.match(/^\[aurvetra\] global_kv cells=(\d+) vram=(\d+) ram=(\d+) page=64$/m);
  if (pool) {
    result.globalCells = Number(pool[1]);
    result.globalVramMiB = Number(pool[2]) / 1048576;
    result.globalRamMiB = Number(pool[3]) / 1048576;
  }
  const qsa = log.match(
    /^strata generate: STRATA_SHARED_KV_POOL=1 \(STRATA_PREFIX_COW=1\): CUDA0 shared KV pool (\d+) cells \((\d+) pages, ([\d.]+) MiB\) across main \+ (\d+) slots /m
  );
  if (qsa && Number(qsa[2]) * 4 === Number(qsa[1])) {
    result.globalCells = Number(qsa[1]);
    result.globalVramMiB = Number(qsa[3]);
    result.globalRamMiB = 0;
    result.qsaSlots = Number(qsa[4]);
  }
  const mtp = log.match(
    /^strata mtp: STRATA_MTP_PREFIX_CASCADE=1 active \(shared 1-layer KV pool ([\d.]+) MiB, (\d+) cells,/m
  );
  if (mtp) {
    result.mtpMiB = Number(mtp[1]);
    result.mtpCells = Number(mtp[2]);
  }
  const stream = log.match(
    /^strata generate: KV streaming: (\d+) of \d+ cells per QSA layer in VRAM, the K\/V in (\d+(?:\.\d+)?) GiB of pinned RAM/m
  );
  if (stream) {
    result.residentCells = Number(stream[1]);
    result.pinnedGiB = Number(stream[2]);
  }
  const slim = log.match(
    /^strata generate: --batch .*?slim slot sessions on CUDA\d+ \((\d+(?:\.\d+)?) MiB each/m
  );
  if (slim) result.perSlotMiB = Number(slim[1]);
  const globalKV = log.match(/^\[glimmer\] ready: .*? kv_global=\S+?host_mib=(\d+(?:\.\d+)?),/m);
  if (globalKV) result.hostGlobalMiB = Number(globalKV[1]);
  const ring = log.match(/^\[glimmer\] ready: .*? swa_ring=(\d+) /m);
  if (ring) result.swaRing = Number(ring[1]);
  const buffers = [...log.matchAll(/^.*?KV buffer size\s*=\s*(\d+(?:\.\d+)?) MiB/gm)];
  if (buffers.length) result.buffersMiB = buffers.reduce((sum, row) => sum + Number(row[1]), 0);
  return result;
}
export async function readCacheAllocation(file: string, offset: number) {
  const f = await fs.open(file, 'r');
  try {
    const bytes = Buffer.alloc(256 * 1024);
    const { bytesRead } = await f.read(bytes, 0, bytes.length, offset);
    return cacheAllocation(bytes.toString('utf8', 0, bytesRead));
  } finally {
    await f.close();
  }
}

// The arena stays allocated. These are samples at allocator events, not real-time
// occupancy. A retirement can leave cached pages and deferred releases behind.
export function lastPageSample(log: string, capacity: number) {
  const sample = [
    ...log.matchAll(
      /^\[aurvetra\] pages (admit|cancel|retire|prefill) used=(\d+) pending=(\d+) peak=(\d+) alloc=(\d+) free=(\d+) evict=(\d+)$/gm
    ),
  ].at(-1);
  if (!sample) return;
  const [used, pending, peak, alloc, freed, evicted] = sample.slice(2).map(Number);
  if (
    ![used, pending, peak, alloc, freed, evicted].every(Number.isSafeInteger) ||
    used > peak ||
    peak > capacity
  )
    return;
  return { event: sample[1], used, pending, peak, alloc, freed, evicted };
}
export async function readPageSample(file: string, offset: number, capacity: number) {
  const handle = await fs.open(file, 'r');
  try {
    const bytes = Buffer.alloc(16384);
    const start = Math.max(offset, (await handle.stat()).size - bytes.length);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
    return lastPageSample(bytes.toString('utf8', 0, bytesRead), capacity);
  } finally {
    await handle.close();
  }
}
