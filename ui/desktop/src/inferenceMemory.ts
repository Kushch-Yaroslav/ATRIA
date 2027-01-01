// AURVETRA. Ignore old runs, prompts, paths and any values without explicit units.
import fs from 'node:fs/promises';

export type CacheAllocation = {
  pinnedGiB?: number;
  residentCells?: number;
  perSlotMiB?: number;
  buffersMiB?: number;
  swaRing?: number;
  hostGlobalMiB?: number;
};
export function cacheAllocation(log: string): CacheAllocation {
  const result: CacheAllocation = {};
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
