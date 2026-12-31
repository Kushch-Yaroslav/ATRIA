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

const source = process.env.AURVETRA_SIDE_PROFILES;
for (const engine of ['llama', 'strata', 'muse-strata']) {
  it.skipIf(!source || (engine === 'muse-strata' && !process.env.AURVETRA_SIDE_STRATA_MUSE))(
    'overlaps managed streams on ' + engine,
    async () => {
      const root = await mkdtemp(join(tmpdir(), 'aurvetra-side-'));
      const service = new ManagedGguf(root);
      try {
        const profiles: GgufProfile[] = JSON.parse(await readFile(source!, 'utf8'));
        const muse = (p: GgufProfile) => /muse.glimmer/i.test(p.name);
        const original = profiles.find((p) => {
          if (engine === 'strata') return p.engine === 'strata' && !muse(p);
          return muse(p) && (engine === 'muse-strata') === (p.engine === 'strata');
        })!;
        const parallel = engine === 'llama' && process.env.AURVETRA_SERIAL === '1' ? 1 : 2;
        const context = engine === 'muse-strata' ? original.context : 262144;
        const profile = await service.save({
          ...original,
          id: undefined,
          context,
          parallel,
          executable:
            engine === 'llama' ? resolve('../../runtime/llama/llama-server') : original.executable,
        });
        const running = await service.activate(profile.id!);
        console.log(
          engine,
          service.state.actualParallel,
          service.state.concurrencyNote,
          service.state.contextTokens
        );
        expect(service.state.actualParallel).toBe(parallel);
        expect(service.state.contextTokens).toBe(context);
        const ep = await service.prepare(profile.id!);
        const side = new SideChat(root, async () => ep);
        const sessionId = 'test';
        const snapshot = {
          provider: profile.providerId!,
          fragments: ['The primary goal is to list names.'],
        };
        const read = () => side.request({ action: 'read', sessionId });
        const send = (question: string) =>
          side.request({ action: 'send', sessionId, question, snapshot });
        const primary = async (role: string, times: number[], limit: number) => {
          const response = await fetch(ep.url + '/v1/chat/completions', {
            method: 'POST',
            headers: {
              authorization: 'Bearer ' + ep.key,
              'content-type': 'application/json',
              'x-local-ai-agent-role': role,
            },
            body: JSON.stringify({
              model: 'local-gguf',
              messages: [
                {
                  role: 'user',
                  content: role + ' List 400 English words and their definitions, in order.',
                },
              ],
              max_tokens: limit,
              stream: true,
              chat_template_kwargs: { enable_thinking: false },
            }),
          });
          if (!response.ok) throw new Error(await response.text());
          const reader = response.body!.getReader();
          const decoder = new TextDecoder();
          let tail = '';
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            const lines = (tail + decoder.decode(value, { stream: true })).split('\n');
            tail = lines.pop()!;
            for (const line of lines)
              if (line.startsWith('data:') && !line.includes('[DONE]')) {
                const delta = JSON.parse(line.slice(5)).choices?.[0]?.delta;
                if (delta?.content || delta?.reasoning_content)
                  times.push(globalThis.performance.now());
              }
          }
        };
        if (parallel === 1) {
          await primary('main', [], 96);
          const runtime = await service.activate(profile.id!);
          const inspect = async () =>
            (
              await (
                await fetch(runtime.url + '/slots', {
                  headers: { Authorization: 'Bearer ' + runtime.key },
                })
              ).json()
            )[0].n_prompt_tokens;
          const before = await inspect();
          await send('Name three European cities.');
          for (let i = 0; i < 1400 && (await read()).phase !== 'idle'; i++) await sleep(50);
          const after = await inspect();
          process.stdout.write(
            JSON.stringify({ before, after, note: service.state.concurrencyNote }) + '\n'
          );
          expect((await read()).error).toBeUndefined();
          expect((await read()).turns[0].answer.length).toBeGreaterThan(1);
          expect(before).toBeGreaterThan(90);
          expect(after).toBe(before);
          expect(service.state.concurrencyNote).toBeUndefined();
          return;
        }
        for (const mode of ['side', 'cancel', 'subagent']) {
          const a: number[] = [],
            b: number[] = [];
          const main = primary('main', a, engine === 'llama' ? 640 : 600);
          const wait = async () => {
            for (let i = 0; i < 600 && a.length < 6; i++) await sleep(25);
          };
          await Promise.race([main, wait()]);
          expect(a.length).toBeGreaterThan(0);
          if (mode === 'subagent') await primary(mode, b, 128);
          else {
            await send(
              engine === 'strata'
                ? 'List 45 cities with their countries. Start immediately.'
                : 'List 25 European capital cities. No explanations.'
            );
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
          }
          await main;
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
          expect((await service.activate(profile.id!)).url).toBe(running.url);
          if (engine === 'llama') {
            const slots = await (
              await fetch(running.url + '/slots', {
                headers: { Authorization: 'Bearer ' + running.key },
              })
            ).json();
            expect(slots[0].n_prompt_tokens).toBeGreaterThan(500);
            expect(slots[1].n_prompt_tokens ?? 0).toBe(0);
          }
          expect(service.state.actualParallel).toBe(2);
        }
        await send('字'.repeat(20000));
        for (let i = 0; i < 600 && (await read()).phase !== 'idle'; i++) await sleep(50);
        expect((await read()).error).toBe('overflow');
        if (engine === 'muse-strata') {
          const response = await fetch(ep.url + '/v1/chat/completions', {
            method: 'POST',
            headers: {
              authorization: 'Bearer ' + ep.key,
              'content-type': 'application/json',
            },
            body: JSON.stringify({
              model: 'local-gguf',
              messages: [{ role: 'user', content: 'Call lookup_city for Kyiv.' }],
              tools: [
                {
                  type: 'function',
                  function: {
                    name: 'lookup_city',
                    description: 'Look up a city.',
                    parameters: {
                      type: 'object',
                      properties: { city: { type: 'string' } },
                      required: ['city'],
                    },
                  },
                },
              ],
              tool_choice: { type: 'function', function: { name: 'lookup_city' } },
              temperature: 0,
              reasoning_effort: 'low',
              max_tokens: 256,
            }),
          });
          const result = await response.json();
          expect(response.ok, JSON.stringify(result)).toBe(true);
          expect(result.choices[0].message.tool_calls[0].function.name).toBe('lookup_city');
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
