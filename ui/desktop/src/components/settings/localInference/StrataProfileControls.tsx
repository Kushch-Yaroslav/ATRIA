// AURVETRA: per-profile Strata controls, with a single explicit apply operation.
import { useState } from 'react';
import { useIntl } from 'react-intl';
import { registerLocalProfile } from '../../../acp/managedLocalProfiles';
import type { GgufProfile, StrataOptions } from '../../../ggufTypes';
import { fields } from '../../../strataTuning';
import { useManagedGgufState } from '../../../hooks/useManagedGgufState';
import { StrataSelector } from '../../StrataControls';
import { ConcurrencySettings } from '../../ConcurrencySettings';
import { Button } from '../../ui/button';

const input =
  'mt-1 block w-full min-w-0 rounded border bg-background-primary p-1.5 text-text-primary';
export default function StrataProfileControls({
  profile,
  options,
  busy,
  run,
}: {
  profile: GgufProfile;
  options: StrataOptions;
  busy: boolean;
  run: (action: () => Promise<void>) => Promise<void>;
}) {
  const ru = useIntl().locale.startsWith('ru');
  const t = (en: string, rus: string) => (ru ? rus : en);
  const [draft, set] = useState(profile);
  const patch = (values: Partial<GgufProfile>) => set((old) => ({ ...old, ...values }));
  const state = useManagedGgufState();
  const loaded = state.profileId === profile.id && state.phase === 'ready';
  const mode = draft.acceleration ?? options.mode;
  const [context, setContext] = useState(options.effectiveContext ?? profile.context);
  const [kv, setKv] = useState(options.effectiveKv ?? 'q8_0');
  const parallel = draft.parallel ?? 1;
  const pooled = parallel > 1 && draft.strataPool !== undefined;
  const [saved, notify] = useState(false);
  const contextChanged =
    context !== (options.effectiveContext ?? profile.context) ||
    kv !== (options.effectiveKv ?? 'q8_0');
  const changed = contextChanged || JSON.stringify(draft) !== JSON.stringify(profile);
  const enabled = draft.visionEnabled ?? !!(draft.strataProjector || options.projector);
  const missing = enabled && !draft.strataProjector && !options.projector;
  const save = async () => {
    const token = await window.electron.ggufDiscoveryAcquire();
    let updated: GgufProfile | undefined;
    try {
      updated = await window.electron.ggufSave(
        pooled
          ? {
              ...draft,
              context,
              cacheK: kv === 'f16' ? 'f16' : 'q8_0',
              cacheV: kv === 'f16' ? 'f16' : 'q8_0',
            }
          : draft
      );
      if (contextChanged || loaded)
        await window.electron.ggufApplyContext(
          profile.id!,
          context,
          kv === 'f16' ? 'f16' : 'q8_0',
          token
        );
    } catch (error) {
      if (updated) await window.electron.ggufSave(profile);
      throw error;
    } finally {
      await window.electron.ggufDiscoveryRelease(token);
    }
    await registerLocalProfile(updated);
    notify(true);
  };
  const number = (
    label: string,
    value: number | undefined,
    write: (v: number | undefined) => void,
    min: number,
    max: number,
    hint: string,
    placeholder?: string,
    step = 1
  ) => (
    <label className="min-w-0">
      {label}
      <input
        className={input}
        type="number"
        min={min}
        max={max}
        step={step}
        placeholder={placeholder ?? t('Profile default', 'Из профиля')}
        value={value ?? ''}
        onChange={(e) => write(e.target.value === '' ? undefined : e.target.valueAsNumber)}
      />
      <span className="text-text-secondary">{hint}</span>
    </label>
  );
  return (
    <form
      className="mt-3 space-y-2 text-xs"
      onSubmit={(e) => {
        e.preventDefault();
        if (changed && !missing) void run(save);
      }}
    >
      <fieldset disabled={busy} className="min-w-0 space-y-2">
        <div className="grid grid-cols-2 gap-3">
          <StrataSelector
            options={options}
            value={mode}
            disabled={busy}
            change={(acceleration) => patch({ acceleration })}
          />
          <label>
            KV Cache
            <select className={input} value={kv} onChange={(e) => setKv(e.target.value)}>
              <option value="q8_0">{options.muse ? 'Q8_0' : 'INT8'}</option>
              <option value="f16">FP16</option>
            </select>
          </label>
          <label>
            {pooled
              ? t('Session window', 'Окно сессии')
              : t('Context per slot', 'Контекст на слот')}
            <input
              className={input}
              type="number"
              min={512}
              max={1048576}
              required
              value={context || ''}
              onChange={(e) => setContext(e.target.valueAsNumber)}
            />
          </label>
          {(options.visionPath || options.projector) && (
            <label className="flex flex-wrap items-center gap-2">
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => patch({ visionEnabled: e.target.checked })}
              />
              Vision
              <span className="text-text-secondary">
                {loaded
                  ? state.activeVision
                    ? t('Active', 'Активно')
                    : t('Inactive', 'Неактивно')
                  : options.projector
                    ? t('Projector found', 'Проектор найден')
                    : t('Select projector', 'Выберите проектор')}
              </span>
            </label>
          )}
        </div>
        {parallel > 1 && (options.pagedPool || draft.strataPool !== undefined) && (
          <div className="grid grid-cols-2 gap-3">
            <label className="col-span-full flex items-center gap-2">
              <input
                type="checkbox"
                checked={pooled}
                disabled={!pooled && (!options.pagedPool || kv === 'f16')}
                onChange={(e) =>
                  patch(
                    e.target.checked
                      ? { strataPool: context }
                      : {
                          strataPool: undefined,
                          strataMinimum: undefined,
                          strataDefaultOutput: undefined,
                        }
                  )
                }
              />
              {t('Shared physical KV pool · INT8 / Q8', 'Общий физический пул KV · INT8 / Q8')}
            </label>
            {pooled && (
              <>
                {number(
                  t('Total budget, tokens', 'Общий бюджет, токены'),
                  draft.strataPool,
                  (v) => patch({ strataPool: v ?? 0 }),
                  context,
                  Math.min(1048576, context * parallel),
                  t(
                    'At least one session window, multiples of 64.',
                    'Не меньше окна сессии, кратно 64.'
                  ),
                  undefined,
                  64
                )}
                {number(
                  t('Minimum reservation', 'Минимальная бронь'),
                  draft.strataMinimum,
                  (v) => patch({ strataMinimum: v }),
                  0,
                  context,
                  t(
                    'Per active chat. Empty for automatic.',
                    'На активный чат. Пусто для автоматической брони.'
                  ),
                  '0',
                  64
                )}
                {number(
                  t('Default output limit', 'Лимит ответа по умолчанию'),
                  draft.strataDefaultOutput,
                  (v) => patch({ strataDefaultOutput: v }),
                  1,
                  context - 8,
                  t(
                    'Only when the client omits the limit. Leave blank to reserve a full window.',
                    'Только для запросов без лимита. Пустое поле сохраняет полное окно.'
                  )
                )}
                <p className="col-span-full text-text-secondary">
                  {options.muse
                    ? t(
                        'Global pages are shared. SWA rings are private. Elastic start applies only to one slot.',
                        'Общие глобальные страницы и отдельные кольца SWA. Эластичный старт действует только с одним слотом.'
                      )
                    : t(
                        'QSA pool stays on GPU. An explicit VRAM cap must cover it.',
                        'Пул QSA остаётся в VRAM. Явный лимит KV в VRAM должен вмещать весь пул.'
                      )}{' '}
                </p>
              </>
            )}
          </div>
        )}
        <ConcurrencySettings profile={{ ...draft, context }} disabled={busy} change={patch} />
        <details>
          <summary className="cursor-pointer py-1 font-medium">
            {t('Advanced settings', 'Расширенные настройки')}
            {options.version ? ' · ' + options.version : ''}
          </summary>
          <div className="grid grid-cols-2 gap-3 py-3">
            {options.visionPath && (
              <label className="col-span-full min-w-0">
                {t('Vision projector (.gguf)', 'Проектор Vision (.gguf)')}
                <div className="flex items-center gap-2">
                  <input
                    className={input}
                    title={draft.strataProjector ?? options.projector}
                    placeholder={options.projector ?? t('Absolute path', 'Абсолютный путь')}
                    value={draft.strataProjector ?? ''}
                    onChange={(e) => patch({ strataProjector: e.target.value || undefined })}
                  />
                  <Button
                    type="button"
                    variant="outline"
                    onClick={async () => {
                      const file = await window.electron.selectFileOrDirectory();
                      if (file) patch({ strataProjector: file });
                    }}
                  >
                    {t('Browse', 'Обзор')}
                  </Button>
                </div>
                <span className="text-text-secondary">
                  {t(
                    'Clear for automatic detection. Use the encoder matching the model.',
                    'Очистите для автоопределения. Используйте проектор своей модели.'
                  )}
                </span>
              </label>
            )}
            {enabled && options.visionDevice && (
              <label>
                {t('Vision device', 'Устройство Vision')}
                <select
                  className={input}
                  value={draft.strataVisionDevice ?? ''}
                  onChange={(e) =>
                    patch({
                      strataVisionDevice: (e.target.value ||
                        undefined) as GgufProfile['strataVisionDevice'],
                    })
                  }
                >
                  <option value="">{t('Profile default', 'Из профиля')}</option>
                  {options.muse && <option value="auto">{t('Automatic', 'Автоматически')}</option>}
                  <option value="cpu">CPU</option>
                  <option value="gpu">GPU</option>
                </select>
                <span className="text-text-secondary">
                  {t(
                    'GPU encoding needs extra VRAM. The engine may fall back to CPU.',
                    'GPU требует дополнительной VRAM. Возможен переход на CPU.'
                  )}
                </span>
              </label>
            )}
            {enabled && options.visionReader && (
              <>
                {number(
                  t('Image token budget', 'Бюджет токенов изображения'),
                  draft.strataVisionTokens,
                  (v) => patch({ strataVisionTokens: v }),
                  64,
                  8192,
                  t('More detail uses more context.', 'Больше деталей занимает больше контекста.')
                )}
                {draft.strataVisionDevice !== 'gpu' &&
                  number(
                    t('Vision CPU threads', 'Потоки Vision на CPU'),
                    draft.strataVisionThreads,
                    (v) => patch({ strataVisionThreads: v }),
                    1,
                    256,
                    t('Limit CPU load during encoding.', 'Ограничивает нагрузку при кодировании.')
                  )}
              </>
            )}
            {options.kvSwa && (
              <label>
                {t('Sliding-window KV', 'KV скользящего окна')}
                <select
                  className={input}
                  value={draft.strataSwa ?? ''}
                  onChange={(e) =>
                    patch({ strataSwa: (e.target.value || undefined) as GgufProfile['strataSwa'] })
                  }
                >
                  <option value="">{t('Profile default', 'Из профиля')}</option>
                  <option value="auto">Auto</option>
                  <option value="fp16">FP16</option>
                  <option value="q8_0">Q8_0</option>
                </select>
              </label>
            )}
            {options.muse &&
              number(
                t('CPU FFN layers', 'Слои FFN на CPU'),
                draft.strataCpuFfn,
                (v) => patch({ strataCpuFfn: v }),
                0,
                52,
                t('Frees VRAM at the cost of CPU work.', 'Разгружает VRAM за счёт CPU.')
              )}
            {options.qwen &&
              number(
                t('VRAM KV cap, tokens', 'Лимит KV в VRAM, токены'),
                draft.strataResident,
                (v) => patch({ strataResident: v }),
                20480,
                1048576,
                t(
                  'A longer context spills to RAM. Limited by free VRAM.',
                  'Длинные контексты используют ОЗУ. Лимит зависит от свободной VRAM.'
                )
              )}
            {fields.map(([key, f]) => {
              if (
                !options.controls?.includes(key) ||
                (f.mode && f.mode !== mode) ||
                (key === 'kvInit' && parallel > 1) ||
                (key === 'reserve' && draft.strataTuning?.experts !== undefined)
              )
                return null;
              const value = draft.strataTuning?.[key],
                write = (v?: number) =>
                  patch({ strataTuning: { ...draft.strataTuning, [key]: v } });
              const label = f.label[ru ? 1 : 0],
                hint = f.hint[ru ? 1 : 0],
                fallback = options.defaults?.[key] ?? t('Profile default', 'Из профиля');
              return (
                <div key={key}>
                  {f.choices ? (
                    <label>
                      {label}
                      <select
                        className={input}
                        value={value ?? ''}
                        onChange={(e) => write(e.target.value ? Number(e.target.value) : undefined)}
                      >
                        <option value="">{fallback}</option>
                        {f.choices.map((n) => (
                          <option key={n}>{n}</option>
                        ))}
                      </select>
                      <span className="text-text-secondary">{hint}</span>
                    </label>
                  ) : (
                    number(label, value, write, f.min, f.max, hint, fallback, f.step)
                  )}
                </div>
              );
            })}
          </div>
        </details>
        {missing && (
          <div role="alert" className="text-amber-600">
            {t(
              'Choose a compatible projector under Advanced settings.',
              'Укажите совместимый проектор в расширенных настройках.'
            )}
          </div>
        )}
        {(((draft.parallel ?? 1) > 1 && context > 131072) ||
          (enabled && draft.strataVisionDevice === 'gpu' && context > 131072)) && (
          <div className="text-amber-600">
            {t(
              'Large windows, extra slots and GPU vision can exceed available memory.',
              'Большое окно, дополнительные слоты и Vision на GPU могут исчерпать память.'
            )}
          </div>
        )}
        <p className="text-text-secondary">
          {t(
            'Launch settings apply on load. Adjust sampling and reasoning in Session settings for the next message.',
            'Параметры запуска применяются при загрузке. Генерация и уровень рассуждений меняются в настройках сессии со следующего сообщения.'
          )}
        </p>
        <div className="flex items-center gap-3">
          <Button type="submit" disabled={!changed || missing || busy}>
            {loaded
              ? t('Apply and restart', 'Применить и перезапустить')
              : t('Save profile', 'Сохранить профиль')}
          </Button>
          {saved && !changed && <span role="status">{t('Saved', 'Сохранено')}</span>}
        </div>
      </fieldset>
    </form>
  );
}
