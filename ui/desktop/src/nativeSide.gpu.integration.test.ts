// Modified by AURVETRA for managed inference concurrency and Side Chat.
// AURVETRA. Opt-in only. Real servers, isolated profile store, synthetic prompts.
import { it, expect, vi } from 'vitest';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import type { GgufProfile } from './ggufTypes';
import { SideChat } from './sideChat';
vi.mock('electron', () => ({ app: {}, ipcMain: {}, BrowserWindow: { getAllWindows: () => [] } }));
import { ManagedGguf } from './managedGguf';

import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { createInterface } from 'node:readline';
import { createServer } from 'node:http';
const bin = process.env.LAD_GENERATION_ACP_BIN;
const source = process.env.AURVETRA_SIDE_PROFILES;
for (const engine of ['llama', 'strata']) {
  it.skipIf(!source || !bin)(
    'overlaps managed streams on ' + engine,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'aurvetra-side-'));
      const service = new ManagedGguf(root);
      try {
        const profiles: GgufProfile[] = JSON.parse(await readFile(source!, 'utf8'));
        const original = profiles.find((p) =>
          engine === 'strata' ? p.engine === 'strata' : /muse.glimmer/i.test(p.name)
        )!;
        const context = engine === 'llama' ? 512000 : 524288;
        const parallel = 2;
        const profile = await service.save({
          ...original,
          id: undefined,
          context,
          parallel,
          executable:
            engine === 'strata' ? original.executable : resolve('../../runtime/llama/llama-server'),
        });
        const ep = await service.prepare(profile.id!);
        let times: number[] = [];
        let last: Record<string, unknown> = {};
        const server = createServer(async (req, res) => {
          try {
            if (req.method === 'GET') {
              res.setHeader('Content-Type', 'application/json');
              res.end(JSON.stringify({ data: [{ id: 'local-gguf', meta: { n_ctx: context } }] }));
              return;
            }
            let text = '';
            for await (const chunk of req) text += chunk;
            const body = JSON.parse(text);
            if (!body.stream || text.includes('---BEGIN USER MESSAGES---')) {
              res.writeHead(503);
              res.end();
              return;
            }
            last = {
              ...body,
              max_tokens: 4096,
              chat_template_kwargs:
                engine === 'llama' ? { reasoning_effort: 'low' } : { enable_thinking: false },
              stop: ['\n81.', '\n81)'],
              stream_options: { include_usage: true },
            };
            const response = await fetch(ep.url + '/v1/chat/completions', {
              method: 'POST',
              headers: {
                authorization: 'Bearer ' + ep.key,
                'content-type': 'application/json',
                'x-local-ai-agent-role': String(req.headers['x-local-ai-agent-role'] ?? 'main'),
              },
              body: JSON.stringify(last),
            });
            res.writeHead(response.status, { 'Content-Type': 'text/event-stream' });
            const reader = response.body!.getReader();
            const decoder = new TextDecoder();
            let tail = '';
            for (;;) {
              const { done, value } = await reader.read();
              if (done) break;
              res.write(value);
              const lines = (tail + decoder.decode(value, { stream: true })).split('\n');
              tail = lines.pop()!;
              for (const line of lines)
                if (line.startsWith('data:') && !line.includes('[DONE]')) {
                  const d = JSON.parse(line.slice(5)).choices?.[0]?.delta;
                  if (d?.content || d?.reasoning_content) times.push(performance.now());
                }
            }
            res.end();
          } catch {
            res.destroy();
          }
        });
        server.listen(0, '127.0.0.1');
        await once(server, 'listening');
        const address = server.address();
        if (!address || typeof address === 'string') throw Error('Expected a TCP listener');
        const url = 'http://127.0.0.1:' + address.port;
        const child = spawn(resolve(bin!), ['acp'], {
          cwd: root,
          env: {
            ...process.env,
            HOME: root,
            GOOSE_PATH_ROOT: join(root, 'app'),
            GOOSE_DISABLE_KEYRING: '1',
            GOOSE_PROVIDER: 'openai',
            GOOSE_MODEL: 'local-gguf',
            GOOSE_MODE: 'chat',
            OPENAI_BASE_URL: url + '/v1',
            OPENAI_API_KEY: 'fixture',
          },
        });
        child.stderr.resume();
        const pending = new Map<
          number,
          { resolve: (reply: unknown) => void; reject: (e: Error) => void }
        >();
        const send = (data: object) =>
          child.stdin.write(JSON.stringify({ jsonrpc: '2.0', ...data }) + '\n');
        createInterface({ input: child.stdout }).on('line', (line) => {
          if (!line.startsWith('{')) return;
          const msg = JSON.parse(line);
          if (msg.method && msg.id !== undefined) {
            send({ id: msg.id, result: {} });
            return;
          }
          const waiter = pending.get(msg.id);
          if (!waiter) return;
          pending.delete(msg.id);
          if (msg.error) waiter.reject(Error(JSON.stringify(msg.error)));
          else waiter.resolve(msg.result);
        });
        let counter = 0;
        function rpc<T = unknown>(method: string, params: object) {
          return new Promise<T>((resolve, reject) => {
            const id = ++counter;
            pending.set(id, { resolve: (v) => resolve(v as T), reject });
            send({ id, method, params });
          });
        }
        try {
          await rpc('initialize', {
            protocolVersion: 1,
            clientCapabilities: {},
            clientInfo: { name: 'goose-desktop', version: '0' },
          });
          const { providerId } = await rpc<{ providerId: string }>(
            '_goose/unstable/providers/custom/create',
            {
              engine: 'openai',
              displayName: 'Generation fixture',
              apiUrl: url,
              apiKey: 'fixture',
              requiresAuth: true,
              models: ['local-gguf'],
              supportsStreaming: true,
              toolshim: false,
              headers: {
                'X-Local-AI-Managed-GGUF': '1',
                'X-Local-AI-Sampling': engine === 'strata' ? 'strata' : 'llama.cpp',
              },
            }
          );
          async function create(value: boolean) {
            await rpc('_goose/unstable/config/upsert', {
              key: 'GOOSE_NATIVE_MODEL_MODE',
              value,
              isSecret: false,
            });
            const { sessionId } = await rpc<{ sessionId: string }>('session/new', {
              cwd: root,
              mcpServers: [],
              _meta: { client: 'goose-desktop', enabledExtensions: [] },
            });
            await rpc('session/set_config_option', {
              sessionId,
              configId: 'provider',
              value: providerId,
            });
            await rpc('session/set_config_option', {
              sessionId,
              configId: 'model',
              value: 'local-gguf',
            });
            await rpc('session/set_mode', { sessionId, modeId: 'chat' });
            return sessionId;
          }

          const sessionId = await create(true);
          const info = await rpc<{ session: { _meta: { providerId: string; modelId: string } } }>(
            '_goose/unstable/session/info',
            { sessionId }
          );
          expect(info.session._meta.providerId).toBe(providerId);
          expect(info.session._meta.modelId).toBe('local-gguf');
          await service.save({ ...profile, providerId });
          const running = await service.activate(profile.id!);
          console.log(
            engine,
            service.state.actualParallel,
            service.state.concurrencyNote,
            service.state.contextTokens
          );
          expect(service.state.actualParallel).toBe(parallel);
          expect(service.state.contextTokens).toBe(context);

          const side = new SideChat(root, (provider, model) =>
            service.prepareSideChat(provider, model)
          );
          const read = () => side.request({ action: 'read', sessionId });
          for (const mode of ['side', 'cancel']) {
            times = [];
            const a = times,
              b: number[] = [];
            const main = rpc<{ stopReason: string }>('session/prompt', {
              sessionId,
              prompt: [
                {
                  type: 'text',
                  text:
                    'List 100 ' +
                    (mode === 'side' ? 'cities in the USA' : 'cities in Asia') +
                    ' with their states or countries. Numbered list only. No explanation.',
                },
              ],
            });
            await Promise.race([
              main,
              vi.waitFor(() => expect(a.length).toBeGreaterThan(5), { timeout: 90000 }),
            ]);
            expect(a.length).toBeGreaterThan(5);
            const messages = last.messages as { role: string; content: string }[];
            expect(messages[0].content).toMatch(/^You are AURVETRA\./);
            expect(JSON.stringify(messages)).not.toContain('European capital');
            const question = 'List 25 European capital cities. No explanations.';
            const snapshot = await rpc<import('./sideChat').Snapshot>('_local_ai/side_snapshot', {
              sessionId,
              question,
            });
            expect(snapshot.provider).toBe(providerId);
            await side.request({ sessionId, action: 'send', snapshot, question });
            let length = 0;
            for (let i = 0; i < 4000; i++) {
              const state = await read();
              if (state.error) throw new Error(state.error);
              const n = state.turns.at(-1)!.answer.length;
              if (n > length) {
                b.push(globalThis.performance.now());
                length = n;
              }
              if (state.phase === 'idle') break;
              if (mode === 'cancel' && b.length >= 8) {
                await side.request({ action: 'stop', sessionId });
                break;
              }
              await sleep(15);
            }
            expect((await main).stopReason).toBe('end_turn');
            expect(!!(await read()).turns.at(-1)?.incomplete).toBe(mode === 'cancel');
            expect(
              (await rpc<{ native: boolean }>('_local_ai/generation', { sessionId })).native
            ).toBe(true);
            const overlap = a.filter((t) => t > b[0] && t < b[b.length - 1]).length;
            process.stdout.write(
              JSON.stringify({
                engine,
                mode,
                primary: a.length,
                auxiliary: b.length,
                overlap,
                after: a.filter((t) => t > b[b.length - 1]).length,
              }) + '\n'
            );
            expect(overlap).toBeGreaterThan(1);
            expect(a.at(-1)!).toBeGreaterThan(b.at(-1)!);
            expect((await service.activate(profile.id!, true)).url).toBe(running.url);
            if (engine === 'llama') {
              const slots = await (
                await fetch(running.url + '/slots', {
                  headers: { Authorization: 'Bearer ' + running.key },
                })
              ).json();
              expect(slots[0].n_prompt_tokens).toBeGreaterThan(400);
              expect(slots[1].n_prompt_tokens ?? 0).toBe(0);
            }
            expect(service.state.actualParallel).toBe(2);
            const replay = await fetch(ep.url + '/v1/chat/completions', {
              method: 'POST',
              headers: { authorization: 'Bearer ' + ep.key, 'content-type': 'application/json' },
              body: JSON.stringify({ ...last, max_tokens: 2 }),
            });
            expect(replay.ok).toBe(true);
            let reused = false;
            for (const line of (await replay.text()).split('\n')) {
              if (!line.startsWith('data:') || line.includes('[DONE]')) continue;
              const f = JSON.parse(line.slice(5));
              if (f.usage?.prompt_tokens) {
                const cached = f.usage.prompt_tokens_details?.cached_tokens;
                process.stdout.write(
                  JSON.stringify({ engine, mode, cached, prompt: f.usage.prompt_tokens }) + '\n'
                );
                reused = cached > 0 && cached >= f.usage.prompt_tokens - 16;
              }
            }
            expect(reused).toBe(true);
          }
        } finally {
          child.kill();
          server.closeAllConnections();
          server.close();
          if (child.exitCode === null && child.signalCode === null) await once(child, 'exit');
        }
      } catch (error) {
        if (service.state.logPath)
          process.stdout.write(
            (await readFile(service.state.logPath, 'utf8').catch(() => '')).slice(-1100)
          );
        throw error;
      } finally {
        await service.shutdown();
        await rm(root, { recursive: true, force: true });
      }
    },
    900000
  );
}
