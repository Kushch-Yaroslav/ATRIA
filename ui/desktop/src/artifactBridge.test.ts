import { expect, it, vi } from 'vitest';
import { EventEmitter } from 'node:events';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { BrowserWindow } from 'electron';
import { artifactAction } from './artifactBridge';

const pick = vi.hoisted(() => vi.fn());
vi.mock('electron', () => ({ app: {}, dialog: { showOpenDialog: pick } }));
function owner() {
  return Object.assign(new EventEmitter(), {
    webContents: new EventEmitter(),
    isDestroyed: () => false,
  }) as unknown as BrowserWindow;
}
it('binds selected files to the issuing window, session, and directory until closed', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aurvetra-grants-'));
  const file = join(root, 'notes.md');
  const win = owner(),
    other = owner();
  const scope = { session: 'alpha', root };
  try {
    await writeFile(file, 'first');
    pick.mockResolvedValue({ filePaths: [file], canceled: false });
    const doc = await artifactAction(win, { ...scope, op: 'open' });
    if (!doc || !('id' in doc)) throw Error('Expected a file');
    const read = { ...scope, op: 'read' as const, id: doc.id };
    expect(await artifactAction(win, read)).toMatchObject({ text: 'first' });
    await expect(artifactAction(other, read)).rejects.toThrow('ACCESS_DENIED');
    await expect(artifactAction(win, { ...read, session: 'beta' })).rejects.toThrow(
      'ACCESS_DENIED'
    );
    await expect(artifactAction(win, { ...read, root: tmpdir() })).rejects.toThrow('ACCESS_DENIED');
    await artifactAction(win, { ...read, op: 'close' });
    await expect(artifactAction(win, read)).rejects.toThrow('ACCESS_DENIED');
  } finally {
    win.emit('closed');
    other.emit('closed');
    await rm(root, { recursive: true, force: true });
  }
});

it('can open the already picked file only after switching to its folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'aurvetra-old-root-'));
  const folder = await mkdtemp(join(tmpdir(), 'aurvetra-new-root-'));
  const file = join(folder, 'prototype.html');
  const win = owner();
  const unrelatedWindow = owner();
  try {
    await writeFile(file, '<main>Prototype</main>');
    pick.mockReset().mockResolvedValue({ filePaths: [file], canceled: false });
    const offer = await artifactAction(win, { session: 'alpha', root, op: 'open' });
    if (!offer || !('ticket' in offer)) throw Error('Expected a folder offer');
    expect(offer).toMatchObject({ folder, fileName: 'prototype.html' });
    expect(offer).not.toHaveProperty('text');

    const request = {
      session: 'alpha',
      root: folder,
      ticket: offer.ticket,
      op: 'openPicked' as const,
    };
    await expect(artifactAction(unrelatedWindow, request)).rejects.toThrow('ACCESS_DENIED');
    await expect(artifactAction(win, { ...request, root })).rejects.toThrow('ACCESS_DENIED');
    await expect(artifactAction(win, { ...request, session: 'beta' })).rejects.toThrow(
      'ACCESS_DENIED'
    );
    expect(await artifactAction(win, request)).toMatchObject({
      name: 'prototype.html',
      text: '<main>Prototype</main>',
    });
    await expect(artifactAction(win, request)).rejects.toThrow('ACCESS_DENIED');
    expect(pick).toHaveBeenCalledOnce();
  } finally {
    win.emit('closed');
    unrelatedWindow.emit('closed');
    await rm(root, { recursive: true, force: true });
    await rm(folder, { recursive: true, force: true });
  }
});
