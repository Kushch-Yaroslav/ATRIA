// AURVETRA. Side Chat is deliberately independent of the agent composer and message renderer.
import { useEffect, useRef, useState } from 'react';
import { useIntl } from 'react-intl';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import { ArrowUp, LoaderCircle, Square, Trash2, X } from 'lucide-react';
import { getAcpClient } from '../acp/acpConnection';
import type { SideState, Snapshot } from '../sideChat';
import { Button } from './ui/button';
import { SideStrataControls } from './StrataControls';
import { useManagedGgufState } from '../hooks/useManagedGgufState';

export function SideChatPanel({
  sessionId,
  provider,
  model,
  close,
}: {
  sessionId: string;
  provider: string;
  model?: string;
  close: () => void;
}) {
  const ru = useIntl().locale.startsWith('ru');
  const runtime = useManagedGgufState();
  const [width, setWidth] = useState(() => Number(localStorage.getItem('side-chat-width')) || 390);
  const [state, setState] = useState<SideState>({ turns: [], phase: 'idle' });
  const [question, setQuestion] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [error, setError] = useState('');
  const bottom = useRef<HTMLDivElement>(null);
  const pinned = useRef(true);
  const running = state.phase !== 'idle';
  const failed = ru
    ? 'Не удалось получить ответ. Проверьте профиль и доступность модели.'
    : 'Could not get a response. Check the profile and model availability.';
  useEffect(() => {
    let active = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const next = await window.electron.sideChat({ sessionId, action: 'read' });
        if (!active) return;
        setState(next);
        if (next.phase !== 'idle') timer = setTimeout(refresh, 90);
      } catch {
        if (active) setError(failed);
      }
    };
    if (!busy) void refresh();
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [sessionId, busy, failed]);
  useEffect(() => {
    if (pinned.current) bottom.current?.scrollIntoView?.({ block: 'nearest' });
  }, [state]);
  async function act(action: 'send' | 'clear' | 'stop') {
    if (busy) return;
    setBusy(true);
    setError('');
    setConfirm(false);
    try {
      if (action === 'send') {
        const client = await getAcpClient();
        const snapshot = (await client.connection.agent.request(
          '_local_ai/side_snapshot' as never,
          { sessionId, question } as never
        )) as unknown as Snapshot;
        if (snapshot.provider !== provider) throw new Error('Session provider changed');
        pinned.current = true;
        setState(await window.electron.sideChat({ sessionId, action, question, snapshot: { ...snapshot, model } }));
        setQuestion('');
      } else setState(await window.electron.sideChat({ sessionId, action }));
    } catch {
      setError(failed);
    } finally {
      setBusy(false);
    }
  }
  const clear = ru ? 'Очистить Side Chat' : 'Clear Side Chat';
  const stop = ru ? 'Остановить ответ' : 'Stop response';
  const resize = (value: number) => {
    const next = Math.max(280, Math.min(window.innerWidth * 0.65, value));
    setWidth(next);
    localStorage.setItem('side-chat-width', String(next));
  };
  const message =
    state.error === 'overflow'
      ? ru
        ? 'Вопрос слишком длинный. Сократите его или увеличьте контекст Side Chat.'
        : 'Shorten the question or increase the Side Chat context.'
      : state.error === 'storage'
        ? ru
          ? 'Не удалось сохранить историю.'
          : 'History could not be saved.'
        : state.error === 'empty'
          ? ru
            ? 'Модель не вернула текст.'
            : 'The model returned no text.'
          : state.error
            ? failed
            : '';
  return (
    <aside
      aria-label="Side Chat"
      className="relative flex h-full min-h-0 shrink-0 flex-col border-l border-border-subtle bg-background-primary text-text-primary"
      style={{ width, maxWidth: '65vw' }}
    >
      <div
        role="separator"
        aria-label="Side Chat"
        aria-orientation="vertical"
        aria-valuenow={width}
        tabIndex={0}
        className="absolute -left-1 top-0 z-10 h-full w-2 touch-none cursor-col-resize hover:bg-text-secondary/20"
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId))
            resize(e.currentTarget.getBoundingClientRect().left + width - e.clientX + 4);
        }}
        onKeyDown={(e) => {
          if (e.key === 'ArrowLeft') resize(width + 24);
          if (e.key === 'ArrowRight') resize(width - 24);
        }}
      />
      <div className="flex items-center gap-1 border-b border-border-subtle px-3 py-2">
        <h2 className="mr-auto text-sm font-medium">Side Chat</h2>
        <Button
          variant="ghost"
          size="sm"
          disabled={busy || !state.turns.length}
          title={clear}
          aria-label={clear}
          onClick={() => setConfirm(true)}
        >
          <Trash2 className="size-4" />
        </Button>
        <Button
          variant="ghost"
          size="sm"
          title={ru ? 'Закрыть' : 'Close'}
          aria-label={ru ? 'Закрыть' : 'Close'}
          onClick={close}
        >
          <X className="size-4" />
        </Button>
      </div>
      <SideStrataControls key={provider} provider={provider} runtime={runtime}/>
      {confirm && (
        <div className="border-b p-3 text-sm" role="alertdialog" aria-label={clear}>
          <p>
            {ru
              ? 'Остановить побочный ответ и удалить только историю Side Chat?'
              : 'Stop the side response and delete only Side Chat history?'}
          </p>
          <Button variant="ghost" size="sm" onClick={() => setConfirm(false)}>
            {ru ? 'Отмена' : 'Cancel'}
          </Button>
          <Button size="sm" onClick={() => void act('clear')}>
            {clear}
          </Button>
        </div>
      )}
      <div
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-4 text-sm"
        onScroll={(e) => {
          const el = e.currentTarget;
          pinned.current = el.scrollHeight - el.scrollTop - el.clientHeight < 90;
        }}
      >
        {!state.turns.length && (
          <p className="text-text-secondary">
            {ru
              ? 'Задайте вопрос о текущей сессии. Ответ останется здесь. Инструменты недоступны.'
              : 'Ask about this session. Replies stay here. Tools are unavailable.'}
          </p>
        )}
        {state.turns.map((turn, i) => (
          <div key={i} className="mb-5 space-y-3 break-words">
            <div className="ml-auto w-fit max-w-[90%] whitespace-pre-wrap rounded-xl bg-background-secondary px-3 py-2">
              {turn.question}
            </div>
            <div className="space-y-2 leading-6 [&_pre]:overflow-x-auto [&_pre]:rounded-lg [&_pre]:bg-background-secondary [&_pre]:p-3 [&_code]:text-xs [&_ul]:list-disc [&_ol]:list-decimal [&_li]:ml-5 [&_table]:block [&_table]:overflow-auto [&_td]:border [&_td]:p-1 [&_h2]:font-semibold">
              <Markdown
                skipHtml
                remarkPlugins={[remarkGfm]}
                components={{ img: () => null, a: ({ children }) => <span>{children}</span> }}
              >
                {turn.answer}
              </Markdown>
            </div>
            {turn.incomplete && (!running || i < state.turns.length - 1) && (
              <span className="text-xs text-text-secondary">
                {ru ? 'Ответ прерван' : 'Incomplete response'}
              </span>
            )}
          </div>
        ))}
        <div ref={bottom} />
      </div>
      <div className="space-y-2 p-3">
        {runtime.concurrencyNote && (
          <div className="text-xs text-amber-600">{runtime.concurrencyNote}</div>
        )}
        {(error || message) && (
          <div role="alert" className="text-xs text-red-500">
            {error || message}
          </div>
        )}
        {(running || busy) && (
          <div role="status" className="flex items-center gap-2 text-xs text-text-secondary">
            <LoaderCircle className="size-3 animate-spin" />
            {busy
              ? ru
                ? 'Подготовка…'
                : 'Preparing…'
              : state.phase === 'waiting'
                ? ru
                  ? 'Ожидание модели или свободного слота…'
                  : 'Waiting for the model or a free slot…'
                : ru
                  ? 'Генерация…'
                  : 'Generating…'}
          </div>
        )}
        <div className="flex items-end gap-2 rounded-xl border border-border-subtle p-2">
          <textarea
            className="min-w-0 flex-1 resize-none bg-transparent p-1 text-sm outline-none"
            aria-label="Side Chat"
            placeholder={ru ? 'Спросить в Side Chat…' : 'Ask in Side Chat…'}
            rows={3}
            value={question}
            maxLength={65536}
            onChange={(e) => setQuestion(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (!e.nativeEvent.isComposing && e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                if (question.trim() && !running) void act('send');
              }
            }}
          />
          {running ? (
            <Button
              size="sm"
              disabled={busy}
              aria-label={stop}
              title={stop}
              onClick={() => void act('stop')}
            >
              <Square className="size-4" />
            </Button>
          ) : (
            <Button
              size="sm"
              disabled={busy || !question.trim()}
              aria-label={ru ? 'Отправить' : 'Send'}
              onClick={() => void act('send')}
            >
              <ArrowUp className="size-4" />
            </Button>
          )}
        </div>
      </div>
    </aside>
  );
}
