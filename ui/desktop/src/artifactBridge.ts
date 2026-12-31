// Modified for AURVETRA: offer the containing folder for a file chosen in the native picker.
import { app, dialog, type BrowserWindow } from 'electron';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  checkedPath,
  readArtifact,
  saveArtifact,
  watchArtifact,
  type ArtifactRequest,
  type ArtifactReply,
} from './artifactFiles';

const grants = new WeakMap<
  BrowserWindow,
  Map<string, { scope: string; root: string; file: string; stop: () => void }>
>();
const picks = new WeakMap<
  BrowserWindow,
  { session: string; folder: string; file: string; ticket: string }
>();

export async function artifactAction(
  win: BrowserWindow,
  request: ArtifactRequest
): Promise<ArtifactReply | undefined> {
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
      picks.delete(win);
    };
    win.once('closed', clear);
    win.webContents.on('will-prevent-unload', (event) => {
      if (!entries.size) return;
      const ru = app.getLocale().startsWith('ru');
      const choice = dialog.showMessageBoxSync(win, {
        type: 'warning',
        title: 'AURVETRA',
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
  if (request.op === 'open' || request.op === 'openPicked') {
    const dir = await realpath(root);
    let file: string;
    if (request.op === 'openPicked') {
      const pick = picks.get(win);
      if (
        !pick ||
        pick.ticket !== request.ticket ||
        pick.session !== session ||
        pick.folder !== dir
      ) {
        throw Error('ACCESS_DENIED');
      }
      picks.delete(win);
      file = pick.file;
    } else {
      picks.delete(win);
      const suggested = path.resolve(dir, request.hint || '');
      const relative = path.relative(dir, suggested);
      const { filePaths, canceled } = await dialog.showOpenDialog(win, {
        defaultPath: relative.startsWith('..') || path.isAbsolute(relative) ? dir : suggested,
        properties: ['openFile'],
      });
      if (canceled || !filePaths.length || win.isDestroyed()) return;
      file = filePaths[0];
      const parent = path.dirname(file);
      const projectPath = path.relative(dir, file);
      if (path.isAbsolute(projectPath) || projectPath.split(path.sep)[0] === '..') {
        const folder = await realpath(parent);
        // Validate the selection before offering a change of workspace.
        await checkedPath(folder, file);
        const ticket = randomUUID();
        picks.set(win, { session, folder, file, ticket });
        return { folder, fileName: path.basename(file), ticket };
      }
    }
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
