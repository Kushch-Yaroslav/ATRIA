// Modified by AURVETRA for managed inference concurrency and Side Chat.
// Local AI Desktop: import profiles produced by STRATA setup.
import { useEffect, useState } from 'react';
import { useIntl } from 'react-intl';
import { deleteLocalProfile, registerLocalProfile } from '../../../acp/managedLocalProfiles';
import type { ProfileEntry } from '../../../ggufTypes';
import { StrataSelector } from '../../StrataControls';
import { ConcurrencySettings } from '../../ConcurrencySettings';
import { Button } from '../../ui/button';

export default function StrataModels() {
  const { locale } = useIntl();
  const ru = locale.startsWith('ru');
  const [profiles, setProfiles] = useState<ProfileEntry[]>([]);
  const [name, setName] = useState('');
  const [file, setFile] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const refresh = () => {
      void window.electron
        .ggufList()
        .then((entries) => {
          setProfiles(entries.filter(({ profile }) => profile.engine === 'strata'));
        })
        .catch((error) => setError(String(error)));
    };
    refresh();
    window.electron.on('gguf-profiles-changed', refresh);
    return () => window.electron.off('gguf-profiles-changed', refresh);
  }, []);
  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await action();
    } catch (error) {
      setError(String(error));
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="space-y-3">
      {profiles.map(({ profile, available, strata }) => (
        <div
          key={profile.id}
          className="flex items-center justify-between gap-3 rounded-lg border p-3"
        >
          <div className="min-w-0 flex-1">
            <div>
              {profile.name}
              {!available && (ru ? ' · Недоступна' : ' · Unavailable')}
            </div>
            <div className="truncate text-xs text-text-secondary" title={profile.model}>
              {profile.model}
            </div>
            {strata && (
              <div className="mt-2 grid grid-cols-2 gap-2">
                <StrataSelector
                  options={strata}
                  value={profile.acceleration ?? strata.mode}
                  disabled={busy}
                  change={(acceleration) =>
                    void run(async () => {
                      await window.electron.ggufSave({ ...profile, acceleration });
                    })
                  }
                />
                {(strata.muse || strata.qwen) && (
                  <label className="text-xs">
                    {strata.muse
                      ? ru
                        ? 'Слои FFN на CPU'
                        : 'CPU FFN layers'
                      : ru
                        ? 'Лимит KV в VRAM, токены'
                        : 'VRAM KV cap, tokens'}
                    <input
                      key={String(profile.strataCpuFfn ?? profile.strataResident)}
                      type="number"
                      min={strata.muse ? 0 : 20480}
                      max={strata.muse ? 64 : 1048576}
                      disabled={busy}
                      placeholder={ru ? 'Из профиля' : 'Profile default'}
                      defaultValue={strata.muse ? profile.strataCpuFfn : profile.strataResident}
                      className="block w-full rounded border bg-background-primary p-1.5"
                      onBlur={(e) => {
                        const input = e.currentTarget;
                        if (!input.reportValidity()) return;
                        const value = input.value === '' ? undefined : input.valueAsNumber;
                        if (value !== (strata.muse ? profile.strataCpuFfn : profile.strataResident))
                          void run(async () => {
                            await window.electron.ggufSave({
                              ...profile,
                              ...(strata.muse
                                ? { strataCpuFfn: value }
                                : { strataResident: value }),
                            });
                          });
                      }}
                    />
                  </label>
                )}
              </div>
            )}
            <ConcurrencySettings
              profile={profile}
              disabled={busy}
              change={(patch) =>
                void run(async () => {
                  await window.electron.ggufSave({ ...profile, ...patch });
                })
              }
            />
          </div>
          <Button
            variant="ghost"
            disabled={busy}
            onClick={() => void run(() => deleteLocalProfile(profile))}
          >
            {ru ? 'Убрать' : 'Remove'}
          </Button>
        </div>
      ))}
      <form
        className="space-y-2 rounded-lg border p-3"
        onSubmit={(event) => {
          event.preventDefault();
          void run(async () => {
            const profile = await window.electron.ggufSave({
              name: name.trim(),
              model: file,
              engine: 'strata',
              executable: '',
              gpuLayers: 0,
              context: 32768,
              cacheK: 'q8_0',
              cacheV: 'q8_0',
            });
            await registerLocalProfile(profile);
            setName('');
            setFile('');
          });
        }}
      >
        <label className="block text-xs">
          {ru ? 'Название модели' : 'Model name'}
          <input
            required
            value={name}
            onChange={(event) => setName(event.target.value)}
            className="mt-1 block w-full rounded border bg-background-primary p-1"
          />
        </label>
        <label className="block text-xs">
          {ru ? 'Профиль STRATA serve (.json)' : 'STRATA serve profile (.json)'}
          <input
            required
            value={file}
            onChange={(event) => setFile(event.target.value)}
            className="mt-1 block w-full rounded border bg-background-primary p-1"
          />
        </label>
        <div className="flex gap-2">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() =>
              void run(async () => {
                const selected = await window.electron.selectFileOrDirectory();
                if (selected) setFile(selected);
              })
            }
          >
            {ru ? 'Выбрать файл' : 'Browse'}
          </Button>
          <Button type="submit" disabled={busy || !name.trim() || !file}>
            {ru ? 'Добавить модель' : 'Add model'}
          </Button>
        </div>
      </form>
      {error && (
        <p role="alert" className="text-xs text-red-500">
          {error}
        </p>
      )}
    </div>
  );
}
