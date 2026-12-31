// AURVETRA
import { it, expect, vi, afterEach } from 'vitest';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { SideChat, fitSidePrompt } from './sideChat';
import { GgufKvScheduler } from './ggufKvScheduler';

const ep = { url: 'http://127.0.0.1:9999', key: 'test' };
const roots: string[] = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  await Promise.all(roots.splice(0).map((dir) => rm(dir, { force: true, recursive: true })));
});
it('pins main and shares other lanes FIFO, including cancellation and cleanup failure', async () => {
  const q = new GgufKvScheduler();
  q.configure(2, 20480, true);
  const signal = new AbortController().signal;
  const aux = await q.acquire(4096, false, signal);
  expect(aux.slot).toBe(1);
  const main = await q.acquire(16384, true, signal);
  expect(main.slot).toBe(0);
  const main2 = q.acquire(16384, true, signal);
  const cancelled = new AbortController();
  const pending = q.acquire(4096, false, cancelled.signal);
  const next = q.acquire(4096, false, signal);
  cancelled.abort();
  await expect(pending).rejects.toMatchObject({ name: 'AbortError' });
  aux.release();
  const after = await next;
  expect(after.slot).toBe(1);
  q.quarantine(1);
  after.release();
  await expect(q.acquire(4096, false, signal)).rejects.toThrow('kvCleanupFailed');
  main.release();
  (await main2).release();
  expect(q.snapshot().active).toBe(0);
});
it('accounts after templating, trims excerpts and excludes all tool and reasoning controls from input', async () => {
  const count = vi.fn(async (url: string, options: NonNullable<Parameters<typeof fetch>[1]>) => {
    const data = JSON.parse(String(options.body));
    expect(data.tools).toBeUndefined();
    return Response.json(
      url.endsWith('/tokenize')
        ? { tokens: Array.from({ length: data.content.length }) }
        : { prompt: JSON.stringify(data.messages) }
    );
  });
  vi.stubGlobal('fetch', count);
  const input = {
    question: 'New question',
    history: [{ question: 'q', answer: 'a' }],
    fragments: ['x'.repeat(20000)],
    tools: [{}],
  };
  const result = await fitSidePrompt(ep, undefined, input, 4096, new AbortController().signal);
  expect(result.messages.at(-1)?.content).toContain(input.question);
  expect(JSON.stringify(result.messages).length).toBeLessThan(3072);
  expect(count.mock.calls.length).toBeGreaterThan(2);
  await expect(
    fitSidePrompt(
      ep,
      undefined,
      { ...input, question: 'q'.repeat(5000) },
      4096,
      new AbortController().signal
    )
  ).rejects.toThrow('contextExceeded');
});
it('stores only visible text per session, survives restart, clears only one history and stops only its request', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'side-chat-test-'));
  roots.push(dir);
  const controller: AbortSignal[] = [];
  const chat = new SideChat(dir, async () => ep);
  const read = (sessionId: string) => chat.request({ action: 'read', sessionId });
  const send = (sessionId: string, question: string) =>
    chat.request({
      action: 'send',
      sessionId,
      question,
      snapshot: { provider: 'p', fragments: ['private snapshot'] },
    });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (_url: string, opts: NonNullable<Parameters<typeof fetch>[1]>) => {
      const input = JSON.parse(String(opts.body));
      if (input.question === 'wait')
        return new Promise((_, reject) => {
          controller.push(opts.signal!);
          opts.signal!.addEventListener('abort', () => reject(new Error('aborted')));
        });
      const frame = {
        choices: [
          {
            delta: {
              content: input.question + ' reply',
              reasoning_content: 'hidden',
              tool_calls: [{ name: 'shell' }],
            },
          },
        ],
      };
      return new Response('data: ' + JSON.stringify(frame) + '\n\ndata: [DONE]\n\n');
    })
  );
  await send('a', 'one');
  await send('b', 'two');
  await vi.waitFor(async () => expect((await read('b')).phase).toBe('idle'));
  const restored = await new SideChat(dir, async () => ep).request({
    action: 'read',
    sessionId: 'b',
  });
  expect(restored.turns).toEqual([{ question: 'two', answer: 'two reply' }]);
  await send('a', 'wait');
  await send('b', 'wait');
  await vi.waitFor(() => expect(controller.length).toBe(2));
  await chat.request({ action: 'stop', sessionId: 'a' });
  expect(controller.map((s) => s.aborted)).toEqual([true, false]);
  await chat.request({ action: 'clear', sessionId: 'a' });
  expect((await read('a')).turns).toEqual([]);
  expect((await read('b')).turns).toHaveLength(2);
  await chat.request({ action: 'stop', sessionId: 'b' });
});

it('counts STRATA text with the same roles and disabled reasoning as the stream', async () => {
  const fetchCount = vi.fn(async () => Response.json({ input_tokens: 640 }));
  vi.stubGlobal('fetch', fetchCount);
  const input = {
    question: 'Now?',
    fragments: ['goal'],
    history: [{ question: 'Before?', answer: 'Yes' }],
  };
  const request = await fitSidePrompt(
    ep,
    'local-strata',
    input,
    4096,
    new AbortController().signal
  );
  expect(fetchCount).toHaveBeenCalledWith(
    ep.url + '/v1/messages/count_tokens',
    expect.objectContaining({
      body: expect.stringContaining('"thinking":{"type":"disabled"}'),
    })
  );
  expect(request).toMatchObject({
    model: 'local-strata',
    reasoning_effort: 'off',
    stream: true,
    chat_template_kwargs: { enable_thinking: false },
  });
  expect(request.messages.map((m) => m.role)).toEqual(['system', 'user', 'assistant', 'user']);
  expect(request).not.toHaveProperty('tools');
});
