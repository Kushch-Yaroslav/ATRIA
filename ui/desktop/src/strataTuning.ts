// AURVETRA: shared allowlist for the profile form and the managed launcher.
import type { StrataMode } from './ggufTypes';

type Field = {
  family: 'muse' | 'qwen';
  flag: string;
  mode?: StrataMode;
  min: number;
  max: number;
  step?: number;
  choices?: number[];
  label: [string, string];
  hint: [string, string];
};
export const tuning = {
  chunk: {
    family: 'muse',
    flag: '--prefill-chunk',
    min: 128,
    max: 4096,
    choices: [128, 256, 512, 1024, 2048, 4096],
    label: ['Prefill chunk', 'Блок обработки запроса'],
    hint: [
      'Smaller chunks use less temporary VRAM.',
      'Меньше токенов в блоке экономит видеопамять.',
    ],
  },
  draftK: {
    family: 'muse',
    mode: 'dflash2',
    flag: '--draft-k',
    min: 4,
    max: 15,
    choices: [4, 7, 8, 15],
    label: ['DFlash-2 window', 'Окно DFlash-2'],
    hint: [
      'Longer drafts cost more when rejected.',
      'Чем длиннее черновик, тем дороже его отклонение.',
    ],
  },
  kvInit: {
    family: 'muse',
    flag: '--kv-init',
    min: 4096,
    max: 32768,
    choices: [4096, 8192, 16384, 32768],
    label: ['Elastic KV · initial tokens', 'Эластичный KV · стартовый объём в токенах'],
    hint: [
      'An explicit value enables growth on demand up to the configured window. Growth may run out of VRAM. Leave blank to inherit the engine profile.',
      'Выбор числа включает рост KV по мере заполнения окна. При росте может не хватить VRAM. Пустое поле сохраняет режим профиля.',
    ],
  },
  slotCache: {
    family: 'muse',
    flag: '--slot-cache-mib',
    min: 0,
    max: 65536,
    label: ['Parked slots, MiB', 'Кэш слотов, МиБ'],
    hint: [
      'RAM for inactive sessions. Zero disables it.',
      'ОЗУ для неактивных сессий. Ноль отключает кэш.',
    ],
  },
  prefill: {
    family: 'qwen',
    flag: '--prefill',
    min: 128,
    max: 8192,
    choices: [128, 256, 512, 1024, 2048, 4096, 8192],
    label: ['Prefill chunk', 'Блок обработки запроса'],
    hint: ['Large chunks increase peak memory.', 'Большие блоки повышают пиковый расход памяти.'],
  },
  experts: {
    family: 'qwen',
    flag: '--expert-cache',
    min: 0,
    max: 10240,
    label: ['Expert slots in VRAM', 'Слоты экспертов в VRAM'],
    hint: [
      'Leave blank for the profile policy. More slots reduce transfers.',
      'Пустое поле сохраняет политику профиля. Больше слотов уменьшает обмен с ОЗУ.',
    ],
  },
  reserve: {
    family: 'qwen',
    flag: '--vram-reserve-mib',
    min: 0,
    max: 65536,
    label: ['GPU reserve, MiB', 'Резерв VRAM, МиБ'],
    hint: [
      'Space left by automatic expert placement.',
      'Память вне автоматического кэша экспертов.',
    ],
  },
  spec: {
    family: 'qwen',
    mode: 'mtp',
    flag: '--spec',
    min: 1,
    max: 8,
    label: ['MTP window', 'Окно MTP'],
    hint: [
      'Number of proposed tokens per verification.',
      'Число предлагаемых токенов за проверку.',
    ],
  },
  minP: {
    family: 'qwen',
    mode: 'mtp',
    flag: '--spec-min-p',
    min: 0,
    max: 1,
    step: 0.01,
    label: ['MTP threshold', 'Порог MTP'],
    hint: [
      'Higher values end uncertain drafts earlier.',
      'Выше порог — короче неуверенные черновики.',
    ],
  },
  draftCap: {
    family: 'qwen',
    mode: 'dflash2',
    flag: '--draft-cap',
    min: 1,
    max: 8,
    label: ['DFlash-2 limit', 'Лимит DFlash-2'],
    hint: ['Maximum verification window.', 'Максимальное окно проверки.'],
  },
  confidence: {
    family: 'qwen',
    mode: 'dflash2',
    flag: '--draft-conf',
    min: 0,
    max: 1,
    step: 0.01,
    label: ['DFlash-2 threshold', 'Порог DFlash-2'],
    hint: [
      'Stop low-confidence proposals earlier.',
      'Останавливает неуверенные предложения раньше.',
    ],
  },
  conversationCache: {
    family: 'qwen',
    flag: '--conversation-cache-mib',
    min: 0,
    max: 65536,
    label: ['Conversation cache, MiB', 'Кэш диалогов, МиБ'],
    hint: [
      'RAM for parked contexts. Zero disables it.',
      'ОЗУ для сохранённых контекстов. Ноль отключает кэш.',
    ],
  },
} satisfies Record<string, Field>;
export type TuningKey = keyof typeof tuning;
export type TuningValues = Partial<Record<TuningKey, number>>;
export const fields = Object.entries(tuning) as [TuningKey, Field][];
