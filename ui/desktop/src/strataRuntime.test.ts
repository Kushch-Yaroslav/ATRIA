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

it('discovers the optional Muse projector without confusing a draft or a partial download', async () => {
  const { findGlimmerProjector } = await import('./strataRuntime');
  const { mkdir } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'strata-vision-'));
  try {
    const model = join(root, 'model.gguf');
    const file = 'mmproj-Muse-Glimmer-1.5-30B-Q8_0.gguf';
    const companion = join(root, 'companions', file);
    await mkdir(join(root, 'companions'));
    await writeFile(join(root, 'dflash-Muse-Glimmer-1.5-30B-Q4_K.gguf'), 'GGUF');
    await writeFile(companion, 'oops');
    expect(await findGlimmerProjector(model, root)).toBeUndefined();
    await writeFile(companion, 'GGUF');
    expect(await findGlimmerProjector(model, root)).toBe(companion);
    await writeFile(join(root, file), 'GGUF');
    expect(await findGlimmerProjector(model, root)).toBe(join(root, file));
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

it('rejects wrong-engine controls, out of range thresholds and unsupported draft lengths', () => {
  const p = { name: 'test', model: 'config.json', executable: 'py', context: 262144, gpuLayers: 0 };
  const m = {
    muse: true,
    qwen: false,
    dflash2: true,
    mtp: false,
    mode: 'dflash2' as const,
    controls: ['draftK' as const],
  };
  expect(() => validateStrata({ ...p, strataTuning: { spec: 3 } }, m)).toThrow();
  expect(() => validateStrata({ ...p, strataTuning: { draftK: 6 } }, m)).toThrow();
  expect(() => validateStrata({ ...p, strataVisionDevice: 'gpu' }, m)).toThrow();
  expect(validateStrata({ ...p, strataTuning: { draftK: 7 } }, m)).toBe('dflash2');
  const q = {
    muse: false,
    qwen: true,
    dflash2: true,
    mtp: true,
    mode: 'mtp' as const,
    controls: ['minP' as const],
  };
  for (const minP of [1.4, -1, NaN, Infinity]) {
    expect(() => validateStrata({ ...p, strataTuning: { minP } }, q)).toThrow();
  }
});
it('explicitly disabling vision ignores an unavailable manual override', async () => {
  const { resolveProjector } = await import('./strataRuntime');
  const p = {
    name: 'test',
    model: 'config.json',
    executable: 'py',
    context: 262144,
    gpuLayers: 0,
    strataProjector: 'missing.gguf',
  };
  const m = {
    muse: true,
    qwen: false,
    dflash2: true,
    mtp: false,
    mode: 'dflash2' as const,
    visionPath: true,
  };
  await expect(resolveProjector(p, m)).rejects.toThrow();
  expect(await resolveProjector({ ...p, visionEnabled: false }, m)).toBeUndefined();
});

it.skipIf(!process.env.STRATA_TEST_PROFILES)(
  'uses the selected engine and separates profile-specific overrides',
  async () => {
    const { createStrataLaunch, readStrataConfig } = await import('./strataRuntime');
    const { readFile } = await import('node:fs/promises');
    const root = await mkdtemp(join(tmpdir(), 'strata-managed-'));
    try {
      for (const muse of [true, false]) {
        const model = join(
          process.env.STRATA_TEST_PROFILES!,
          muse ? 'muse-q5-dflash2.json' : 'qwen4-35b-q6.json'
        );
        const original = await readFile(model, 'utf8');
        const { options } = await readStrataConfig(model);
        expect(options.visionPath).toBe(true);
        for (const visionEnabled of [true, false]) {
          const profile = {
            name: 'probe',
            model,
            context: 16384,
            executable: '',
            gpuLayers: 0,
            visionEnabled,
            strataTuning: muse
              ? { chunk: 512, draftK: 4, kvInit: 8192 }
              : { prefill: 2048, spec: 4, minP: 0.55 },
            strataVisionDevice: 'cpu' as const,
          };
          const launch = await createStrataLaunch(
            profile,
            19822,
            'local-test',
            root,
            join(root, 'test.log')
          );
          try {
            const config = JSON.parse(await readFile(launch.args.at(-1)!, 'utf8'));
            expect(config.args.includes(muse ? '--mmproj' : '--vision')).toBe(visionEnabled);
            expect(launch.vision).toBe(visionEnabled);
            const opt = (key: string) => config.args[config.args.indexOf(key) + 1];
            expect(opt(muse ? '--prefill-chunk' : '--prefill')).toBe(muse ? '512' : '2048');
            expect(opt(muse ? '--draft-k' : '--spec')).toBe('4');
            if (muse) {
              expect(opt('--kv-init')).toBe('8192');
              expect(opt('--elastic')).toBe('1');
            } else {
              expect(config.args).not.toContain('--kv-init');
              expect(opt('--spec-min-p')).toBe('0.55');
            }
            if (visionEnabled)
              expect(muse ? opt('--vision-mode') : config.vision.gpu).toBe(muse ? 'cpu' : false);
          } finally {
            await launch.cleanup();
          }
        }
        expect(await readFile(model, 'utf8')).toBe(original);
      }
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  }
);
