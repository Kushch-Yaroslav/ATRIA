// Modified by AURVETRA for managed inference and versioned Strata installations.
// Local AI Desktop: launch a STRATA model behind the managed OpenAI gateway.
import fs from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { getHardwareStats } from './contextDiscovery/contextHardware';
import type { GgufProfile, StrataOptions, StrataMode } from './ggufTypes';

const windows = process.platform === 'win32';
const windowsRuntime = path.join(process.resourcesPath ?? '.', 'strata');
export const bundledStrataConfig = windows ? path.join(windowsRuntime, 'qwen4-q6.json') : undefined;
export const bundledStrataId = 'strata-windows-qwen4-q6';
const strataRoot = () =>
  process.env.AURVETRA_STRATA_ROOT ?? path.join(homedir(), '.local/share/AURVETRA/Strata-runtime');
export const strataWindowsPython = path.join(windowsRuntime, 'control/python/python.exe');
export const strataContextLimit = 1_048_576;

async function resolveRuntime(muse: boolean, qwen4: boolean) {
  if (windows) {
    if (muse) throw new Error('Muse Glimmer requires a Strata installation with strata-glimmer.');
    return {
      python: strataWindowsPython,
      cli: path.join(windowsRuntime, 'control/strata.py'),
      engine: path.join(windowsRuntime, 'engine/strata.exe'),
      vision: path.join(windowsRuntime, 'engine/strata-vision.exe'),
    };
  }
  const root = strataRoot();
  if (!path.isAbsolute(root)) throw new Error('AURVETRA_STRATA_ROOT must be absolute.');
  const active = path.join(root, 'current');
  const release = await fs.realpath(active);
  const isCurrent = await fs.stat(path.join(release, 'control', 'BUNDLE.json')).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== 'ENOENT') throw error;
      return false;
    }
  );
  if (muse && !isCurrent)
    throw new Error('The selected Strata version does not support Muse Glimmer.');
  const engineDir = path.join(
    release,
    isCurrent ? (muse ? 'glimmer' : qwen4 ? 'q4_lite' : 'engine') : 'runtime/engine'
  );
  const state = path.join(root, 'state');
  return {
    python: path.join(
      release,
      isCurrent ? 'control/python/bin/python3' : 'runtime/venv/bin/python'
    ),
    cli: path.join(release, isCurrent ? 'control/strata.py' : 'terminal/strata.py'),
    engine: path.join(engineDir, muse ? 'strata-glimmer' : 'strata'),
    vision: path.join(engineDir, 'strata-vision'),
    libDirs: isCurrent ? [engineDir] : undefined,
    env: isCurrent
      ? { STRATA_HOME: state, STRATA_DATA_DIR: state, STRATA_STATE_DIR: state }
      : undefined,
  };
}

function flag(args: string[], name: string): string | undefined {
  const index = args.indexOf(name);
  return index < 0 ? undefined : args[index + 1];
}

export async function readStrataConfig(file: string) {
  if (!path.isAbsolute(file) || !file.toLowerCase().endsWith('.json'))
    throw new Error('Choose an absolute path to a STRATA serve JSON profile.');
  const stat = await fs.stat(file);
  if (!stat.isFile() || stat.size > 1024 * 1024) throw new Error('Invalid STRATA profile file.');
  const portable = windows && path.normalize(file) === bundledStrataConfig;
  const disk = path.parse(process.execPath).root;
  const config = JSON.parse(await fs.readFile(file, 'utf8'), (_key, value) =>
    portable && typeof value === 'string' && value.startsWith('$DISK/')
      ? path.join(disk, value.slice(6))
      : value
  );
  if (
    !Array.isArray(config.args) ||
    !config.args.every((arg: unknown) => typeof arg === 'string') ||
    typeof config.model_name !== 'string' ||
    !config.model_name.trim() ||
    typeof config.tokenizer !== 'string' ||
    !path.isAbsolute(config.tokenizer)
  )
    throw new Error('STRATA profile needs args, model_name and an absolute tokenizer path.');
  const muse = config.arch === 'muse-glimmer';
  const model = flag(config.args, '--model');
  const draft =
    muse && config.drafting !== 'off'
      ? (flag(config.args, '--draft') ?? config.glimmer_draft)
      : undefined;
  const glimmerProjector = muse
    ? (flag(config.args, '--mmproj') ?? config.glimmer_mmproj)
    : undefined;
  if (muse && (!model || (draft !== undefined && typeof draft !== 'string'))) {
    throw new Error('Muse Glimmer profiles require --model and an optional DFlash-2 GGUF path.');
  }
  const files = [
    config.tokenizer,
    model,
    glimmerProjector,
    flag(config.args, '--pack'),
    flag(config.args, '--native'),
    flag(config.args, '--native-dense-gguf'),
    flag(config.args, '--ple-gguf'),
    flag(config.args, '--expert-profile'),
    config.vision?.mmproj,
    config.vision?.model,
  ].filter((file): file is string => typeof file === 'string');
  if (!files.slice(1).length || files.some((file) => !path.isAbsolute(file)))
    throw new Error('STRATA model files must use absolute paths.');
  const runtime = await resolveRuntime(
    muse,
    config._qwen4_split === true || config.arch === 'qwen4exp_q4_lite'
  );
  await Promise.all([
    fs.access(runtime.python, 1),
    fs.access(runtime.cli, 4),
    fs.access(runtime.engine, 1),
    ...files.map((file) => fs.access(file, 4)),
  ]);
  const qwen =
    config._qwen4_split === true &&
    /qwen4[_.-]35b[_.-]a3b/i.test(path.basename(flag(config.args, '--native') ?? ''));
  const mtp = !muse && flag(config.args, '--mtp');
  const companions = path.join(strataRoot(), 'companions');
  const pack = muse
    ? (config.glimmer_draft ??
      flag(config.args, '--draft') ??
      (!windows && /muse-glimmer-1[.]5-30b/i.test(path.basename(model!))
        ? path.join(companions, 'dflash-Muse-Glimmer-1.5-30B-Q4_K.gguf')
        : undefined))
    : qwen && !windows
      ? (flag(config.args, '--draft-model') ??
        path.join(companions, 'qwen4/dflash2/qwen4-35b-a3b-dflash2.q4_0.pack'))
      : undefined;
  const vocab = path.join(path.dirname(runtime.cli), 'data/draft_vocab.bin');
  const readable = async (file?: string) =>
    !!file &&
    path.isAbsolute(file) &&
    (await fs.access(file, 4).then(
      () => true,
      () => false
    ));
  const options: StrataOptions = {
    muse,
    qwen,
    mode:
      config.drafting === 'off'
        ? 'off'
        : draft || config.drafting === 'dflash2'
          ? 'dflash2'
          : mtp
            ? 'mtp'
            : 'off',
    mtp:
      !!mtp &&
      (await readable(mtp)) &&
      (!qwen ||
        ((await readable(path.join(mtp, 'dense.bin'))) &&
          (await readable(path.join(mtp, 'experts.bin'))))),
    dflash2:
      (await readable(pack)) &&
      (muse ||
        ((await readable(vocab)) &&
          (await readable(path.join(flag(config.args, '--pack') ?? '', 'native_experts.txt'))))),
  };
  return { ...config, runtime, muse, glimmerProjector, options, pack, vocab, mtp };
}

export function validateStrata(profile: GgufProfile, options: StrataOptions) {
  const mode = profile.acceleration ?? options.mode;
  if (mode !== 'off' && ((mode !== 'mtp' && mode !== 'dflash2') || !options[mode]))
    throw new Error('Strata: unavailable accelerator or missing draft: ' + mode);
  const memory = options.muse ? profile.strataCpuFfn : profile.strataResident;
  if (
    memory !== undefined &&
    (!Number.isInteger(memory) ||
      memory < (options.muse ? 0 : 20480) ||
      memory > (options.muse ? 64 : strataContextLimit))
  )
    throw new Error('Strata: invalid memory setting');
  return mode;
}

export async function observedMode(file: string, offset: number): Promise<StrataMode | undefined> {
  const handle = await fs.open(file, 'r');
  try {
    const bytes = Buffer.alloc(256 * 1024);
    const size = (await handle.stat()).size;
    const start = Math.max(size > offset ? offset : 0, size - bytes.length);
    const { bytesRead } = await handle.read(bytes, 0, bytes.length, start);
    const log = bytes.toString('utf8', 0, bytesRead);
    const value = [
      ...log.matchAll(/^(?:strata start:.*?drafter=(\S+)|\[glimmer\] ready:.*? draft=([01]))/gm),
    ].at(-1);
    if (!value) return;
    if (value[2]) return value[2] === '1' ? 'dflash2' : 'off';
    if (value[1] === 'mtp' || value[1] === 'dflash2') return value[1];
    if (['off', 'none', 'disabled'].includes(value[1])) return 'off';
    return undefined;
  } finally {
    await handle.close();
  }
}

export async function createStrataLaunch(
  profile: GgufProfile,
  port: number,
  key: string,
  root: string,
  logPath: string
) {
  const source = await readStrataConfig(profile.model);
  const args: string[] = [...source.args];
  const remove = (name: string) => {
    for (let index = args.indexOf(name); index !== -1; index = args.indexOf(name))
      args.splice(index, 2);
  };
  const set = (name: string, value: string | number) => {
    remove(name);
    args.push(name, String(value));
  };
  const parallel = profile.parallel ?? 1;
  if (![1, 2, 3, 4].includes(parallel)) throw new Error('Unsupported STRATA parallel count');
  for (const option of ['--batch', '--slots', '--parallel']) remove(option);
  const { muse } = source;
  const mode = validateStrata(profile, source.options);
  if (muse) {
    remove('--draft');
    if (mode === 'dflash2') set('--draft', source.pack);
    if (profile.strataCpuFfn !== undefined) set('--cpu-ffn', profile.strataCpuFfn);
    if (profile.acceleration) set('--suffix', 0);
  } else if (profile.acceleration || source.options.qwen) {
    for (const option of [
      '--mtp',
      '--draft',
      '--draft-model',
      '--draft-tap',
      '--draft-fallback',
      '--draft-conf',
      '--mtp-draft-vocab',
      '--spec',
      '--spec-min-p',
    ])
      remove(option);
    if (mode === 'off' && source.options.qwen) set('--suffix-draft', 0);
    if (mode === 'mtp') {
      set('--mtp', source.mtp);
      set('--spec', flag(source.args, '--spec') ?? 3);
      set('--spec-min-p', flag(source.args, '--spec-min-p') ?? 0.5);
    } else if (mode === 'dflash2') {
      set('--draft', 'dflash2');
      set('--draft-model', source.pack);
      set('--draft-fallback', 'none');
      set('--draft-tap', 'block-input');
      set('--mtp-draft-vocab', source.vocab);
      set('--spec', 6);
      set('--draft-conf', 0.35);
    }
  }
  const kv = profile.cacheK === 'f16' ? 'fp16' : 'int8';
  if (muse) {
    for (const option of ['--capacity', '--ctx', '--max-context']) remove(option);
    set('--ctx', profile.context);
    set('--kv', kv === 'int8' ? 'q8_0' : kv);
    set('--parallel', parallel);
    if (profile.visionEnabled === false) {
      remove('--mmproj');
      remove('--vision-mode');
    } else if (source.glimmerProjector && !flag(args, '--mmproj')) {
      set('--mmproj', source.glimmerProjector);
    }
  } else {
    set('--max-context', profile.context);
    set('--kv', kv);
    const configuredResident = profile.strataResident ?? Number(flag(args, '--kv-resident'));
    remove('--kv-resident');
    if (windows && flag(args, '--ple-io') === 'direct') set('--ple-io', 'mmap');
    const grow = args.indexOf('--kv-grow');
    if (grow >= 0) args.splice(grow, 1);
    const hardware = await getHardwareStats();
    // Qwen4 reports ten QSA layers. Reserve GPU memory for weights, scratch,
    // and the expert cache before assigning the remaining budget to resident KV.
    const bytesPerCell = kv === 'fp16' ? 20_480 : 10_560;
    const runtimeReserve = Math.min(18 * 1024 ** 3, (hardware.vramTotalBytes ?? 0) * 0.8);
    const available = (hardware.vramAvailableBytes ?? 0) - runtimeReserve;
    // QSA keeps the solo session as well as one full state per batch lane.
    const copies = parallel > 1 ? parallel + 1 : 1;
    const resident = Math.min(
      configuredResident > 0 ? configuredResident : Infinity,
      Math.max(20_480, Math.floor(available / copies / bytesPerCell / 1024) * 1024)
    );
    if (
      parallel > 1 &&
      (!source._qwen4_split || available < Math.min(20480, profile.context) * bytesPerCell * copies)
    )
      throw new Error('STRATA: unverified batch layout or insufficient VRAM');
    const hostAvailable = hardware.ramTotalBytes - hardware.ramUsedBytes;
    if (
      source._qwen4_split &&
      (parallel > 1 || profile.context > resident) &&
      hostAvailable < 34 * 1024 ** 3 + copies * profile.context * bytesPerCell
    )
      throw new Error('Insufficient available RAM for the STRATA model and streamed KV cache.');
    if (profile.context > resident) {
      set('--kv-resident', resident);
    }
    if (source._qwen4_split) {
      if (profile.context > 262_144) {
        set('--rope-scaling', 'yarn');
        set('--rope-scale', profile.context / 262_144);
      } else {
        remove('--rope-scaling');
        remove('--rope-scale');
      }
    }
  }
  const vision =
    !muse && profile.visionEnabled !== false && source.vision?.mmproj
      ? {
          exe: source.runtime.vision,
          mmproj: source.vision.mmproj,
          model: source.vision.model,
          gpu: false,
          max_tokens: source.vision.max_tokens,
          threads: source.vision.threads,
        }
      : undefined;
  if (!vision) {
    const index = args.indexOf('--vision');
    if (index >= 0) args.splice(index, 1);
  }
  const directory = await fs.mkdtemp(path.join(root, 'strata-'));
  const configPath = path.join(directory, 'serve.json');
  try {
    await fs.writeFile(
      configPath,
      JSON.stringify({
        exe: source.runtime.engine,
        lib_dirs: source.runtime.libDirs,
        parallel,
        args,
        cwd: root,
        log: logPath + '.engine',
        tokenizer: source.tokenizer,
        model_name: source.model_name,
        arch: source.arch,
        shape_title: source.shape_title,
        _qwen4_split: source._qwen4_split === true,
        strict_model: true,
        host: '127.0.0.1',
        port,
        api_key: key,
        gpu: 0,
        gpus_asked: true,
        allowed_hosts: ['127.0.0.1', 'localhost'],
        drafting: muse || profile.acceleration || source.options.qwen ? mode : source.drafting,
        glimmer_draft: muse ? flag(args, '--draft') : undefined,
        ui_vision_enabled: muse && profile.visionEnabled === false ? false : undefined,
        effort: source.effort,
        thinking: source.thinking,
        reasoning_effort: source.reasoning_effort,
        vision,
      }),
      { mode: 0o600 }
    );
    return {
      executable: source.runtime.python,
      env: source.runtime.env,
      args: [source.runtime.cli, 'serve', '--config', configPath],
      cleanup: () => fs.rm(directory, { recursive: true, force: true }),
      model: source.model_name as string,
      muse,
      mode,
      logOffset: await fs.stat(logPath + '.engine').then(
        (s) => s.size,
        () => 0
      ),
    };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  }
}
