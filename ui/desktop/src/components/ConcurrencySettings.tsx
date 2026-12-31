// AURVETRA
import { useIntl } from 'react-intl';
import type { GgufProfile } from '../ggufTypes';
import { useManagedGgufState } from '../hooks/useManagedGgufState';

export function ConcurrencySettings({
  profile,
  change,
  disabled,
}: {
  profile: GgufProfile;
  change: (patch: Partial<GgufProfile>) => void;
  disabled: boolean;
}) {
  const ru = useIntl().locale.startsWith('ru');
  const state = useManagedGgufState();
  const active = state.phase === 'ready' && state.profileId === profile.id;
  const locked =
    !!profile.gpuBlockIds ||
    (profile.moeCacheMode !== 'standard' &&
      (!!profile.moeCacheMiB || profile.moeCacheMode === 'automatic'));
  const select = 'block w-full rounded border p-1.5 bg-background-primary text-text-primary';
  return (
    <div className="col-span-full grid grid-cols-2 gap-2 py-2 text-xs">
      <label>
        {ru ? 'Параллельные последовательности' : 'Inference concurrency'}
        <select
          className={select}
          value={profile.parallel ?? (locked || profile.engine === 'strata' ? 1 : 2)}
          disabled={disabled}
          onChange={(e) => change({ parallel: Number(e.target.value) })}
        >
          {[1, 2, 3, 4].map((n) => (
            <option key={n} value={n} disabled={locked && n > 1}>
              {n}
              {n === 1
                ? ru
                  ? ' · последовательно'
                  : ' · serial'
                : n === 2 && profile.engine !== 'strata'
                  ? ru
                    ? ' · рекомендуется'
                    : ' · recommended'
                  : ''}
            </option>
          ))}
        </select>
      </label>
      <label>
        {ru ? 'Контекст Side Chat' : 'Side Chat context'}
        <select
          className={select}
          value={profile.sideContext ?? 4096}
          disabled={disabled}
          onChange={(e) => change({ sideContext: Number(e.target.value) })}
        >
          {[4096, 8192, 16384].map((n) => (
            <option key={n}>{n}</option>
          ))}
        </select>
      </label>
      <div className="col-span-full text-text-secondary">
        {locked
          ? ru
            ? 'Для этого размещения MoE доступен один слот.'
            : 'Custom MoE placement requires one slot.'
          : profile.engine === 'strata'
            ? ru
              ? 'Для каждого слота Strata может выделить полное окно.'
              : 'Strata may allocate a full context per slot.'
            : ru
              ? 'Квота добавляется к окну агента для каждого дополнительного слота.'
              : 'Each additional slot adds this quota to the primary window.'}{' '}
        {ru ? 'Применяется при следующей загрузке.' : 'Applies on next load.'}
        {active && (
          <div role="status">
            {ru ? 'Запрошено при запуске' : 'Requested at launch'} {state.requestedParallel} ·{' '}
            {ru ? 'Доступно' : 'Available'} {state.actualParallel}
            {state.concurrencyNote && <div className="text-amber-600">{state.concurrencyNote}</div>}
          </div>
        )}
      </div>
    </div>
  );
}
