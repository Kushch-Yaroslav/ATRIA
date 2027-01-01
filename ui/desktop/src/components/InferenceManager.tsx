// AURVETRA. Read-only engine samples, request policy changes at admission boundaries.
import { useEffect, useState } from 'react';
import { Activity } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle, DialogDescription } from './ui/dialog';
import { acpChatSessionStore } from '../acp/chatSessionStore';
import { ChatState } from '../types/chatState';
import { useIntl } from '../i18n';
import type { InferenceView, Policy, RequestView } from '../inferenceMonitor';
import type { MemorySnapshot, MemoryReading } from '../memoryTelemetryTypes';

const memory = (r?: MemoryReading | null) =>
  r ? `${(r.used / 2 ** 30).toFixed(1)} / ${(r.total / 2 ** 30).toFixed(1)} GiB` : '—';
const colors = ['bg-teal-500', 'bg-indigo-500', 'bg-amber-500', 'bg-sky-500'];
export function InferenceManager({ compact = false }: { compact?: boolean }) {
  const { locale } = useIntl();
  const t = (ru: string, en: string) => (locale.startsWith('ru') ? ru : en);
  const fmt = (n?: number) => n?.toLocaleString(locale) ?? '—';
  const [open, setOpen] = useState(false);
  const [sample, setSample] = useState<InferenceView | null>();
  const [ram, setRam] = useState<MemorySnapshot>();
  const [revision, refresh] = useState(0);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    if (!open) {
      setSample(undefined);
      return;
    }
    let alive = true,
      timer: ReturnType<typeof setTimeout> | undefined,
      busy = false;
    const read = async () => {
      clearTimeout(timer);
      if (document.hidden || busy || !alive) return;
      busy = true;
      try {
        const [view, mem] = await Promise.all([
          window.electron.ggufInferenceView(),
          window.electron.memorySample().catch(() => undefined),
        ]);
        if (alive) {
          setSample(view);
          setRam(mem);
        }
      } catch {
        if (alive) setFailed(true);
      } finally {
        busy = false;
        if (alive && !document.hidden) timer = setTimeout(read, 2000);
      }
    };
    void read();
    document.addEventListener('visibilitychange', read);
    return () => {
      alive = false;
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', read);
    };
  }, [open, revision]);
  async function change(action: Policy) {
    try {
      await window.electron.ggufInferencePolicy(action);
      setFailed(false);
    } catch {
      setFailed(true);
    }
    refresh((v) => v + 1);
  }
  const v = sample;
  const title = t('Управление инференсом', 'Inference Manager');
  const select = 'bg-background-primary border border-border-primary rounded-md px-2 py-1 text-xs';
  const state = (row: RequestView) => {
    const active =
      row.sessionId && row.role === 'main'
        ? acpChatSessionStore.getSnapshot(row.sessionId)
        : undefined;
    if (row.phase === 'idle' && active) {
      if (active.chatState === ChatState.Compacting) return t('Сжатие', 'Compacting');
      if (active.chatState === ChatState.WaitingForUserInput)
        return t('Ждёт ввода', 'Awaiting input');
      if (active.activePromptAttemptId) return t('Между запросами', 'Between requests');
    }
    return {
      waiting: t(
        'Очередь · нужен доступный слот и квота',
        'Queued · needs eligible slot and quota'
      ),
      prefill: t('Подготовка / prefill', 'Preparing / prefill'),
      generating: t('Генерация', 'Generating'),
      idle: t('Слот освобождён', 'Released'),
      error: t('Ошибка', 'Error'),
      cancelled: t('Отменено', 'Cancelled'),
    }[row.phase];
  };
  const reserved = v?.rows.filter((r) => r.admitted && !r.released) ?? [];
  const facts = v
    ? [
        [t('Окно GGUF', 'GGUF window'), fmt(v.maximum)],
        [t('Настроено', 'Configured'), fmt(v.configured)],
        [t('Лимит на запрос', 'Request limit'), fmt(v.quota)],
        [
          t('Слоты движка заняты', 'Engine slots busy'),
          v.slots ? `${v.slots.filter((s) => s.busy).length} / ${v.slots.length}` : '—',
        ],
        ['RAM · ' + t('система', 'system'), memory(ram?.ram)],
        ['VRAM · ' + t('система', 'system'), ram?.gpus.map(memory).join(' · ') || '—'],
        [
          v.allocation?.globalCells
            ? t('Глобальный KV', 'Global KV')
            : v.allocation?.pinnedGiB
              ? 'KV · pinned RAM'
              : t('Буферы KV', 'KV buffers'),
          v.allocation?.globalCells
            ? fmt((v.allocation.globalVramMiB ?? 0) + (v.allocation.globalRamMiB ?? 0)) + ' MiB'
            : v.allocation?.pinnedGiB
              ? v.allocation.pinnedGiB + ' GiB'
              : v.allocation?.buffersMiB
                ? fmt(v.allocation.buffersMiB) + ' MiB'
                : t('Нет данных', 'Unavailable'),
        ],
        [t('В очереди', 'Queued'), fmt(v.waiting)],
      ]
    : [];
  return (
    <>
      <button
        type="button"
        title={title}
        aria-label={title}
        onClick={() => {
          setFailed(false);
          setOpen(true);
        }}
        className="inline-flex items-center gap-2 rounded-md p-1.5 text-xs text-text-secondary hover:bg-background-secondary hover:text-text-primary"
      >
        <Activity size={16} />
        {!compact && title}
      </button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="sm:max-w-3xl max-h-[85vh] overflow-y-auto text-text-primary">
          <div>
            <DialogTitle>{title}</DialogTitle>
            <DialogDescription className="mt-1">
              {v
                ? v.model
                : sample === undefined
                  ? '…'
                  : t('Нет работающей локальной модели', 'No local model is running')}
            </DialogDescription>
          </div>
          {failed && (
            <p role="alert">{t('Не удалось обновить данные', 'Could not update runtime data')}</p>
          )}
          {v && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
                <span>
                  {v.engine} {v.version} · {v.accelerator ?? '—'} · Vision{' '}
                  {v.vision === undefined ? '—' : v.vision ? t('вкл.', 'on') : t('выкл.', 'off')}
                </span>
                <select
                  className={select}
                  aria-label={t('Стратегия', 'Strategy')}
                  value={v.adaptive ? 'adaptive' : 'dedicated'}
                  onChange={(e) =>
                    void change({ profileId: v.profileId, adaptive: e.target.value === 'adaptive' })
                  }
                >
                  <option value="adaptive">Adaptive</option>
                  <option value="dedicated">Dedicated</option>
                </select>
              </div>
              <dl className="grid grid-cols-2 sm:grid-cols-4 gap-3 rounded-xl bg-background-secondary p-4 text-xs tabular-nums">
                {facts.map(([name, value]) => (
                  <div key={name}>
                    <dt className="text-text-secondary">{name}</dt>
                    <dd className="mt-1 font-medium">{value}</dd>
                  </div>
                ))}
              </dl>
              <section className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <strong>
                    {v.pooled
                      ? t('Бюджет пула', 'Pool budget')
                      : t('Логический бюджет', 'Logical budget')}{' '}
                    · {fmt(v.poolTokens)}
                  </strong>
                  <span>
                    {t('Свободно', 'Free')} {fmt(v.poolTokens - v.reservedTokens)}
                  </span>
                </div>
                {v.pooled && (
                  <div className="flex flex-wrap justify-between gap-2 text-text-secondary">
                    <span>
                      {t('Учтено в активных запросах', 'Reported in active requests')} ·{' '}
                      {reserved.some((r) => r.prompt === undefined)
                        ? '—'
                        : fmt(
                            reserved.reduce((sum, r) => sum + (r.prompt ?? 0) + (r.output ?? 0), 0)
                          )}
                    </span>
                    <span>
                      {t('Забронировано', 'Reserved')} · {fmt(v.reservedTokens)}
                    </span>
                  </div>
                )}
                <div className="flex h-3 gap-px overflow-hidden rounded-full bg-background-secondary ring-1 ring-border-primary">
                  {reserved.map((row, i) => (
                    <div
                      key={row.id}
                      className={colors[i % 4]}
                      style={{ width: (100 * row.quota) / v.poolTokens + '%' }}
                      title={row.sessionId}
                    >
                      <div
                        className="h-full bg-background-primary/65 ml-auto"
                        style={{
                          width:
                            100 *
                              Math.max(0, 1 - ((row.prompt ?? 0) + (row.output ?? 0)) / row.quota) +
                            '%',
                        }}
                      />
                    </div>
                  ))}
                </div>
                <p className="text-text-secondary">
                  {t(
                    'Яркий цвет — учтённые токены, светлый — остаток квоты. Серый — свободный бюджет.',
                    'Solid shows reported tokens, tint shows remaining quota, grey shows free budget.'
                  )}
                </p>
                <p>
                  {v.pooled
                    ? t('Общие страницы KV', 'Shared KV pages')
                    : v.unified
                      ? t(
                          'Общий KV · полное окно защищено',
                          'Unified KV · protected primary window'
                        )
                      : t(
                          'Фиксированные окна · слоты назначает движок',
                          'Fixed windows · engine assigns slots'
                        )}
                  {' · '}
                  {v.active}/{v.capacity} {t('броней', 'reservations')}
                </p>
                <div className="flex flex-wrap gap-x-3 text-text-secondary">
                  {v.allocation?.globalCells !== undefined && (
                    <>
                      <span>
                        {t('Пул', 'Pool')} · {fmt(v.allocation.globalCells)} {t('ячеек', 'cells')}
                      </span>
                      <span>KV VRAM · {fmt(v.allocation.globalVramMiB)} MiB</span>
                      <span>KV RAM · {fmt(v.allocation.globalRamMiB)} MiB</span>
                      {v.allocation.mtpMiB !== undefined && (
                        <span>MTP · {fmt(v.allocation.mtpMiB)} MiB</span>
                      )}
                      {v.pages ? (
                        <span>
                          {t('Последний замер страниц', 'Last page sample')} · {v.pages.event} ·{' '}
                          {fmt(v.pages.used)} / {fmt(v.allocation.glimmerPages)}
                          {' · '}
                          {t('Отложено', 'Pending')} {fmt(v.pages.pending)} · {t('Пик', 'Peak')}{' '}
                          {fmt(v.pages.peak)}
                          {' · '}
                          {t(
                            'Выделено / возвращено за запуск',
                            'Allocated / returned since load'
                          )}{' '}
                          {fmt(v.pages.alloc)} / {fmt(v.pages.freed)}
                        </span>
                      ) : (
                        <span>
                          {t(
                            'Занято физических страниц · нет данных',
                            'Physical pages in use · unavailable'
                          )}
                        </span>
                      )}
                    </>
                  )}
                  {!v.pooled && v.allocation?.glimmerPages && (
                    <span>
                      {t('Глобальные страницы', 'Global pages')} · {fmt(v.allocation.glimmerPages)}{' '}
                      × 64
                    </span>
                  )}
                  {v.allocation?.perSlotMiB && (
                    <span>
                      {t('Состояние одного слота', 'Per-slot state')} ·{' '}
                      {fmt(v.allocation.perSlotMiB)} MiB
                    </span>
                  )}
                  {v.allocation?.residentCells && (
                    <span>
                      QSA · {fmt(v.allocation.residentCells)}{' '}
                      {t('ячеек на слой в VRAM', 'cells per layer in VRAM')}
                    </span>
                  )}
                  {!v.pooled && v.allocation?.hostGlobalMiB !== undefined && (
                    <span>
                      {t('Глобальный KV в RAM', 'Global KV in RAM')} ·{' '}
                      {fmt(v.allocation.hostGlobalMiB)} MiB
                    </span>
                  )}
                  {v.allocation?.swaRing && (
                    <span>
                      SWA · {fmt(v.allocation.swaRing)} {t('токенов на слой', 'tokens per layer')}
                    </span>
                  )}
                </div>
                {v.slots && (
                  <div className="flex gap-2 flex-wrap">
                    {v.slots.map((slot) => (
                      <span
                        key={slot.id}
                        className="min-w-36 flex-1 rounded-md border border-border-primary px-2 py-1 tabular-nums"
                      >
                        #{slot.id} {slot.busy ? t('занят', 'busy') : t('свободен', 'free')} ·{' '}
                        {fmt(slot.prompt)} / {fmt(slot.limit)}
                        {slot.prompt !== undefined && slot.limit > 0 && (
                          <span className="mt-1 block h-1 bg-background-secondary rounded-full overflow-hidden">
                            <span
                              className={
                                slot.busy
                                  ? 'block h-full bg-teal-500'
                                  : 'block h-full bg-text-secondary/40'
                              }
                              style={{
                                width: Math.min(100, (100 * slot.prompt) / slot.limit) + '%',
                              }}
                            />
                          </span>
                        )}
                      </span>
                    ))}
                  </div>
                )}
                <p className="text-text-secondary">
                  {t(
                    'Показаны токены запроса и предел слота. Движок может хранить префикс после ответа. Освобождение слота не гарантирует возврат памяти.',
                    'Figures show prompt tokens and slot limits. Idle slots can retain prefixes and allocated memory.'
                  )}
                </p>
                {v.note && <p className="text-amber-600">{v.note}</p>}
              </section>
              <section className="text-xs">
                <h3 className="font-semibold mb-1">
                  {t('Запросы текущего запуска', 'Requests this run')}
                </h3>
                {!v.rows.length && <p>{t('Запросов пока нет', 'No requests yet')}</p>}
                {v.rows.map((row) => {
                  const name =
                    row.sessionId && acpChatSessionStore.getSnapshot(row.sessionId)?.session?.name;
                  const used =
                    row.prompt === undefined ? undefined : row.prompt + (row.output ?? 0);
                  const i = reserved.indexOf(row);
                  return (
                    <div
                      key={row.id}
                      className="border-t border-border-primary py-2 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-medium">
                          {i >= 0 && (
                            <span
                              className={'inline-block rounded-full mr-2 w-2 h-2 ' + colors[i % 4]}
                            />
                          )}
                          {name || row.sessionId || t('Без идентификатора', 'Unidentified')} ·{' '}
                          {row.role === 'side'
                            ? 'Side Chat'
                            : row.role === 'main'
                              ? t('Основной', 'Main')
                              : t('Субагент', 'Subagent')}
                        </div>
                        <div className="mt-1 text-text-secondary">
                          {state(row)} {i >= 0 && v.engine === 'llama.cpp' ? '#' + row.lane : ''} ·{' '}
                          {fmt(used)} / {fmt(row.quota)} · {row.speed?.toFixed(1) ?? '—'} tok/s ·{' '}
                          {t('очередь', 'wait')}{' '}
                          {fmt((row.admitted ?? row.released ?? Date.now()) - row.queued)} ms
                        </div>
                      </div>
                      {v.unified && v.capacity > 1 && row.sessionId && row.role === 'main' && (
                        <label
                          className="flex items-center gap-1"
                          title={t(
                            'Ждать основное окно со следующего запроса',
                            'Wait for primary window from next request'
                          )}
                        >
                          <input
                            type="checkbox"
                            checked={row.fullWindow ?? false}
                            onChange={(e) =>
                              void change({
                                profileId: v.profileId,
                                role: 'main',
                                sessionId: row.sessionId!,
                                priority: row.priority,
                                fullWindow: e.target.checked,
                              })
                            }
                          />
                          {t('Полное окно', 'Full window')}
                        </label>
                      )}
                      {row.sessionId && (
                        <select
                          className={select}
                          aria-label={t('Приоритет', 'Priority') + ' ' + row.sessionId}
                          value={row.priority}
                          onChange={(e) =>
                            void change({
                              profileId: v.profileId,
                              role: row.role,
                              sessionId: row.sessionId!,
                              priority: Number(e.target.value),
                            })
                          }
                        >
                          <option value={2}>{t('Высокий', 'High')}</option>
                          <option value={1}>{t('Обычный', 'Normal')}</option>
                          <option value={0}>{t('Фоновый', 'Background')}</option>
                        </select>
                      )}
                    </div>
                  );
                })}
              </section>
              <p className="text-xs text-text-secondary">
                {v.capacity === 1
                  ? t(
                      'Один слот обслуживает очередь последовательно.',
                      'A single slot serves requests in sequence.'
                    )
                  : v.adaptive
                    ? v.unified
                      ? t(
                          'Короткие запросы могут занять свободный дополнительный слот.',
                          'Bounded short requests may use a free secondary slot.'
                        )
                      : t('Все чаты используют свободные слоты.', 'All chats can use free slots.')
                    : t(
                        'Один слот для основных чатов, остальные для Side Chat и субагентов.',
                        'One slot for main chats, others for Side Chat and subagents.'
                      )}{' '}
                {t(
                  'Приоритет и стратегия действуют до перезагрузки модели.',
                  'Priority and strategy last until model reload.'
                )}
              </p>
            </>
          )}
        </DialogContent>
      </Dialog>
    </>
  );
}
