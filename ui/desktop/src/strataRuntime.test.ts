// AURVETRA. Only the new launch's ready line can prove active acceleration.
import { it, expect } from 'vitest';
import { mkdtemp, rm, writeFile, appendFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { observedMode, validateStrata } from './strataRuntime';

it('ignores previous launches and command lines when reading the engine log', async () => {
  const root = await mkdtemp(join(tmpdir(), 'strata-ready-'));
  try {
    const file = join(root, 'engine.log');
    const previous = 'strata start: engine=native drafter=mtp switches=1\n';
    await writeFile(file, previous);
    expect(await observedMode(file, 0)).toBe('mtp');
    await appendFile(file, 'engine started: --draft dflash2\n');
    expect(await observedMode(file, previous.length)).toBeUndefined();
    await appendFile(file, 'strata start: engine=native drafter=dflash2 switches=1\n');
    expect(await observedMode(file, previous.length)).toBe('dflash2');
    await writeFile(file, '[glimmer] ready: arch=ampere draft=0 suffix=0\n');
    expect(await observedMode(file, 0)).toBe('off');
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});
it('validates saved modes even for direct IPC callers', () => {
  const profile = {
    name: 'Muse',
    model: 'serve.json',
    executable: 'python',
    context: 262144,
    gpuLayers: 0,
  };
  const options = { muse: true, qwen: false, mode: 'dflash2' as const, dflash2: true, mtp: false };
  expect(validateStrata(profile, options)).toBe('dflash2');
  expect(() => validateStrata({ ...profile, acceleration: 'mtp' }, options)).toThrow();
  expect(validateStrata({ ...profile, acceleration: 'off' }, { ...options, dflash2: false })).toBe(
    'off'
  );
});
