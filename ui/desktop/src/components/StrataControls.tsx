// AURVETRA. Controls share the main session provider and its supervised process.
import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import type { ProfileEntry, RuntimeState, StrataMode, StrataOptions } from '../ggufTypes';
import { Button } from './ui/button';

function label(mode: StrataMode, ru: boolean) {
  return mode === 'mtp' ? 'MTP' : mode === 'dflash2' ? 'DFlash-2' : ru ? 'Без ускорения' : 'Off';
}
export function StrataSelector({
  options,
  value,
  change,
  disabled,
}: {
  options: StrataOptions;
  value: StrataMode;
  change: (mode: StrataMode) => void;
  disabled: boolean;
}) {
  const ru = useIntl().locale.startsWith('ru');
  return (
    <label className="block text-xs">
      {ru ? 'Ускорение' : 'Acceleration'}
      <select
        className="block w-full rounded border bg-background-primary p-1.5 text-text-primary"
        disabled={disabled}
        value={value}
        onChange={(e) => change(e.target.value as StrataMode)}
      >
        {(['off', 'mtp', 'dflash2'] as const).map((mode) => {
          const unavailable = mode !== 'off' && !options[mode];
          const incompatible = mode === 'mtp' ? options.muse : !options.muse && !options.qwen;
          const reason = incompatible
            ? ru
              ? 'модель не поддерживается'
              : 'unsupported model'
            : ru
              ? 'нет совместимого черновика'
              : 'compatible draft missing';
          return (
            <option key={mode} disabled={unavailable} value={mode}>
              {label(mode, ru)}
              {unavailable ? ' · ' + reason : ''}
            </option>
          );
        })}
      </select>
    </label>
  );
}

export function SideStrataControls({
  provider,
  runtime,
}: {
  provider: string;
  runtime: RuntimeState;
}) {
  const ru = useIntl().locale.startsWith('ru');
  const [entry, setEntry] = useState<ProfileEntry>();
  const [mode, setMode] = useState<StrataMode>('off');
  const [slots, setSlots] = useState(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    if (!window.electron.ggufList) return;
    let version = 0;
    const refresh = async () => {
      const rev = ++version;
      const found = (await window.electron.ggufList()).find(
        (e) => e.profile.providerId === provider && e.strata
      );
      if (rev !== version) return;
      setEntry(found);
      if (found?.strata) {
        setMode(found.profile.acceleration ?? found.strata.mode);
        setSlots(found.profile.parallel ?? 1);
      }
    };
    const update = () => void refresh().catch(() => setEntry(undefined));
    update();
    window.electron.on('gguf-profiles-changed', update);
    return () => {
      version++;
      window.electron.off('gguf-profiles-changed', update);
    };
  }, [provider]);
  if (!entry?.strata || entry.profile.providerId !== provider) return null;
  const id = entry.profile.id!;
  const ready = runtime.phase === 'ready' && runtime.profileId === id;
  const apply = async () => {
    setBusy(true);
    setError('');
    try {
      await window.electron.ggufApplyStrata(id, mode, slots);
    } catch (e) {
      setError(
        String(e).includes('runtimeBusy')
          ? ru
            ? 'Модель занята. Дождитесь завершения генерации и повторите.'
            : 'Model busy. Wait for generation to finish and retry.'
          : String(e)
      );
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-2 border-b border-border-subtle px-3 py-2 text-xs">
      <div className="truncate text-text-secondary" title={entry.profile.name}>
        {entry.profile.name}
      </div>
      <div role="status">
        {ready
          ? (runtime.activeAcceleration
              ? label(runtime.activeAcceleration, ru)
              : ru
                ? 'Режим не подтверждён'
                : 'Unverified') +
            ' · ' +
            (ru ? 'Слотов' : 'Slots') +
            ' ' +
            runtime.actualParallel
          : busy
            ? ru
              ? 'Перезапуск…'
              : 'Restarting…'
            : ru
              ? 'Загрузите основную модель'
              : 'Load the main model'}
      </div>
      <div className="grid grid-cols-2 items-end gap-2">
        <StrataSelector
          options={entry.strata}
          disabled={busy || !ready}
          value={mode}
          change={setMode}
        />
        <label className="flex items-center gap-1 py-1">
          <input
            type="checkbox"
            disabled={busy || !ready}
            checked={slots > 1}
            onChange={(e) =>
              setSlots(e.target.checked ? Math.max(2, entry.profile.parallel ?? 2) : 1)
            }
          />
          {ru ? 'Параллельно' : 'Parallel'}
        </label>
      </div>
      <Button
        variant="outline"
        size="sm"
        className="w-full text-xs"
        disabled={
          !ready ||
          busy ||
          (runtime.activeAcceleration === mode &&
            runtime.actualParallel === slots &&
            entry.profile.parallel === slots &&
            entry.profile.acceleration === mode)
        }
        onClick={() => void apply()}
      >
        {ru ? 'Применить и перезапустить модель' : 'Apply and restart model'}
      </Button>
      {error && (
        <div role="alert" className="break-words text-amber-600">
          {error}
        </div>
      )}
    </div>
  );
}
