// Modified for AURVETRA: distinguish project-boundary errors from unsafe paths.
import { constants, watch } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createHash, randomUUID } from 'node:crypto';

export type ArtifactRequest = { session: string; root: string } & (
  | { op: 'open'; hint?: string }
  | { op: 'openPicked'; ticket: string }
  | { op: 'read' | 'close'; id: string }
  | { op: 'save'; id: string; version: string; text: string }
);
export type Artifact = {
  id: string;
  name: string;
  ext: string;
  version: string;
  text: string;
  image: boolean;
};
export type ArtifactFolderOffer = { folder: string; fileName: string; ticket: string };
export type ArtifactReply = Artifact | ArtifactFolderOffer;
const images = /^(png|jpe?g|gif|webp|avif)$/;
const supported =
  /^(md|markdown|txt|html?|css|less|scss|[cm]?[jt]sx?|jsonl?|svg|csv|tsv|rs|py|rb|php|java|kt|sh|go|swift|cpp|c|h|hpp|toml|ya?ml|xml|sql|log|tex|vue|svelte)$/;
const max = 2 * 1024 * 1024;
export async function checkedPath(root: string, file: string) {
  const relative = path.relative(root, file);
  const parts = relative.split(path.sep);
  if (!relative || path.isAbsolute(relative) || parts[0] === '..') {
    throw Error('OUTSIDE_PROJECT');
  }
  if (parts.some((part) => part.startsWith('.')) || (await fs.realpath(file)) !== file) {
    throw Error('UNSAFE_PATH');
  }
  const ext = path.extname(file).slice(1).toLowerCase();
  if (!images.test(ext) && !supported.test(ext)) throw Error('UNSUPPORTED');
  const stat = await fs.lstat(file);
  if (!stat.isFile() || stat.nlink !== 1) throw Error('UNSAFE_FILE');
  if (stat.size > (images.test(ext) ? 8 : 1) * max) throw Error('TOO_LARGE');
  return { ext, stat, relative };
}
export async function readArtifact(root: string, file: string, id: string): Promise<Artifact> {
  const { ext, stat, relative } = await checkedPath(root, file);
  const fd = await fs.open(file, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const current = await fd.stat();
    if (
      current.ino !== stat.ino ||
      current.dev !== stat.dev ||
      current.size !== stat.size ||
      current.nlink !== 1
    )
      throw Error('CHANGED');
    const bytes = Buffer.alloc(stat.size);
    let offset = 0;
    while (offset < bytes.length) {
      const { bytesRead } = await fd.read(bytes, offset, bytes.length - offset, offset);
      if (!bytesRead) throw Error('CHANGED');
      offset += bytesRead;
    }
    if ((await fd.stat()).mtimeMs !== current.mtimeMs) throw Error('CHANGED');
    const image = images.test(ext);
    const text = image
      ? 'data:image/' + (ext === 'jpg' ? 'jpeg' : ext) + ';base64,' + bytes.toString('base64')
      : new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(bytes);
    if (text.includes('\0')) throw Error('BINARY');
    return {
      id,
      name: relative,
      ext,
      version: createHash('sha256').update(bytes).digest('hex'),
      text,
      image,
    };
  } finally {
    await fd.close();
  }
}
const saving = new Set<string>();
export async function saveArtifact(
  root: string,
  file: string,
  id: string,
  version: string,
  text: string
) {
  if (saving.has(file)) throw Error('BUSY');
  saving.add(file);
  try {
    const { stat, ext } = await checkedPath(root, file);
    if (
      images.test(ext) ||
      typeof text !== 'string' ||
      text.includes('\0') ||
      Buffer.byteLength(text) > max
    )
      throw Error('INVALID_TEXT');
    const temp = path.join(path.dirname(file), '.aurvetra-' + randomUUID());
    const fd = await fs.open(temp, 'wx', 0o600);
    try {
      try {
        await fd.writeFile(text);
        await fd.chmod(stat.mode & 0o777);
        await fd.sync();
      } finally {
        await fd.close();
      }
      if ((await readArtifact(root, file, id)).version !== version) throw Error('CONFLICT');
      await fs.rename(temp, file);
      const saved = await readArtifact(root, file, id);
      if (saved.text !== text) throw Error('CONFLICT');
      return saved;
    } finally {
      await fs.unlink(temp).catch(() => undefined);
    }
  } finally {
    saving.delete(file);
  }
}
export function watchArtifact(file: string, notify: () => void) {
  let timer: ReturnType<typeof setTimeout>;
  const watcher = watch(path.dirname(file), (_, name) => {
    if (!name || name === path.basename(file)) {
      clearTimeout(timer);
      timer = setTimeout(notify, 180);
    }
  });
  watcher.on('error', notify);
  return () => {
    clearTimeout(timer);
    watcher.close();
  };
}
