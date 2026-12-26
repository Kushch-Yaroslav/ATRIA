import { app, dialog, type BrowserWindow } from 'electron';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { readArtifact, saveArtifact, watchArtifact, type ArtifactRequest } from './artifactFiles';

const grants = new WeakMap<
  BrowserWindow,
  Map<string, { scope: string; root: string; file: string; stop: () => void }>
>();
export async function artifactAction(win: BrowserWindow, request: ArtifactRequest) {
  const { session, root } = request;
  if (!session || !path.isAbsolute(root)) throw Error('INVALID_PROJECT');
  const scope = JSON.stringify([session, root]);
  let tabs = grants.get(win);
  if (!tabs) {
    const entries = new Map();
    tabs = entries;
    grants.set(win, entries);
    const clear = () => {
      for (const entry of entries.values()) entry.stop();
      entries.clear();
    };
    win.once('closed', clear);
    win.webContents.on('will-prevent-unload', (event) => {
      if (!entries.size) return;
      const ru = app.getLocale().startsWith('ru');
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        title: 'Atria',
        message: ru
          ? 'Есть несохранённые изменения в артефактах. Закрыть без сохранения?'
          : 'Discard unsaved changes in project files?',
        buttons: ru ? ['Остаться', 'Закрыть без сохранения'] : ['Stay', 'Discard changes'],
        defaultId: 0,
        cancelId: 0,
      });
      if (choice === 1) event.preventDefault();
    });
    win.webContents.on('did-start-navigation', (_event, _url, inPlace, main) => {
      if (main && !inPlace) clear();
    });
  }
  if (request.op === 'open') {
    const dir = await realpath(root);
    const suggested = path.resolve(dir, request.hint || '');
    const relative = path.relative(dir, suggested);
    const { filePaths, canceled } = await dialog.showOpenDialog(win, {
      defaultPath: relative.startsWith('..') || path.isAbsolute(relative) ? dir : suggested,
      properties: ['openFile'],
    });
    if (canceled || !filePaths.length || win.isDestroyed()) return;
    const file = filePaths[0];
    for (const [id, tab] of tabs)
      if (tab.scope === scope && tab.file === file) return readArtifact(dir, file, id);
    if (tabs.size >= 20) throw Error('TAB_LIMIT');
    const id = randomUUID();
    const doc = await readArtifact(dir, file, id);
    if (win.isDestroyed()) return;
    const stop = watchArtifact(file, () => {
      if (!win.isDestroyed()) win.webContents.send('artifact-change', id);
    });
    tabs.set(id, { file, scope, root: dir, stop });
    return doc;
  }
  const { id } = request;
  const tab = tabs.get(id);
  if (!tab || tab.scope !== scope) throw Error('ACCESS_DENIED');
  if (request.op === 'close') {
    tab.stop();
    tabs.delete(id);
    return;
  }
  if ((await realpath(root)) !== tab.root) throw Error('PROJECT_CHANGED');
  return request.op === 'save'
    ? saveArtifact(tab.root, tab.file, id, request.version, request.text)
    : readArtifact(tab.root, tab.file, id);
}
