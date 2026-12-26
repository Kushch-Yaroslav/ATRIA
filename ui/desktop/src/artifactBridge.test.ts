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
  const root = await mkdtemp(join(tmpdir(), 'atria-grants-'));
  const file = join(root, 'notes.md');
  const win = owner(),
    other = owner();
  const scope = { session: 'alpha', root };
  try {
    await writeFile(file, 'first');
    pick.mockResolvedValue({ filePaths: [file], canceled: false });
    const doc = await artifactAction(win, { ...scope, op: 'open' });
    const read = { ...scope, op: 'read' as const, id: doc!.id };
    expect((await artifactAction(win, read))?.text).toBe('first');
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
