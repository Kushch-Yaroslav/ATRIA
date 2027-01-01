// Modified by AURVETRA for managed inference concurrency and Side Chat.
// Local AI Desktop additions. External inference profiles are not agent runtimes.
export type StrataMode = 'off' | 'mtp' | 'dflash2';
export type StrataOptions = {
  mode: StrataMode;
  mtp: boolean;
  dflash2: boolean;
  muse: boolean;
  qwen: boolean;
  controls?: import('./strataTuning').TuningKey[];
  defaults?: Partial<Record<import('./strataTuning').TuningKey, string>>;
  projector?: string;
  visionDevice?: boolean;
  visionReader?: boolean;
  visionPath?: boolean;
  kvSwa?: boolean;
  pagedPool?: boolean;
  version?: string;
  effectiveContext?: number;
  effectiveKv?: string;
};
export interface GgufProfile {
  id?: string;
  name: string;
  model: string;
  executable: string;
  backend?: 'external' | 'native';
  engine?: 'strata';
  acceleration?: StrataMode;
  strataResident?: number;
  strataPool?: number;
  strataMinimum?: number;
  strataDefaultOutput?: number;
  strataTuning?: import('./strataTuning').TuningValues;
  strataVisionDevice?: 'cpu' | 'gpu' | 'auto';
  strataProjector?: string;
  strataVisionTokens?: number;
  strataVisionThreads?: number;
  strataSwa?: 'auto' | 'q8_0' | 'fp16';
  strataCpuFfn?: number;
  gpuLayers: number;
  context: number;
  providerId?: string;
  projector?: string;
  visionEnabled?: boolean;
  projectorCpu?: boolean;
  draft?: string;
  speculativeMode?: 'off' | 'mtp-embedded' | 'mtp-external' | 'draft-simple';
  draftTokens?: number;
  draftMinTokens?: number;
  draftGpuLayers?: number;
  draftCacheK?: string;
  draftCacheV?: string;
  draftUbatch?: number;
  cacheK?: string;
  cacheV?: string;
  kvOffload?: boolean;
  flashAttention?: 'auto' | 'on' | 'off';
  parallel?: number;
  sideContext?: number;
  threads?: number;
  batch?: number;
  ubatch?: number;
  cpuMoe?: boolean;
  nCpuMoe?: number;
  tensorOverride?: string;
  moeCacheMiB?: number;
  moeCacheMode?: 'standard' | 'automatic' | 'manual';
  gpuBlockIds?: number[];
  placementIdentity?: string;
  jinja?: boolean;
  chatTemplate?: string;
}
export interface RuntimeProbe {
  executable: string;
  version: string;
  flags: string[];
  cacheTypes: string[];
  devices: string;
  gpuAvailable: boolean;
  apiKeyEnvironment: boolean;
  speculativeModes: string[];
  diagnosis: 'gpuVisible' | 'devicesInaccessible' | 'backendUnsupported';
}
export type RuntimePhase = 'idle' | 'validating' | 'starting' | 'ready' | 'stopping' | 'failed';
export interface RuntimeState {
  contextTokens?: number;
  requestedParallel?: number;
  activeAcceleration?: StrataMode;
  activeVision?: boolean;
  actualParallel?: number;
  concurrencyNote?: string;
  phase: RuntimePhase;
  profileId?: string;
  error?: string;
  args?: string[];
  logPath?: string;
}
export interface ProfileEntry {
  strata?: StrataOptions;
  profile: GgufProfile;
  available: boolean;
  error?: string;
}
export interface GgufEndpoint {
  url: string;
  key: string;
  logPath?: string;
  args?: string[];
}
export interface GgufDiscoveryProgress {
  busy: boolean;
  profileId?: string;
  stage: string;
  probeCount: number;
  currentCandidate?: { context: number; kv: 'f16' | 'q8_0'; phase: 'base' | 'search' | 'final' };
  error?: string;
}
export interface GgufDiscoveryCatalog {
  modelId: string;
  hardLimit: number;
  identityKey: string;
  selectedContext: number;
  selectedKv: 'f16' | 'q8_0' | 'custom';
  supportedKv: Array<'f16' | 'q8_0'>;
  q8UnavailableReason?: string;
  options: import('./contextDiscovery/contextEstimator').ContextDiscoveryOption[];
  previous: import('./contextDiscovery/contextEstimator').ContextDiscoveryOption[];
}
export type GgufDiscoveryResult =
  import('./contextDiscovery/contextEstimator').ContextDiscoveryResult;
