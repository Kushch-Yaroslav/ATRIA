import { it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, writeFile, readFile, rm, symlink, link, rename } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { readArtifact, saveArtifact, watchArtifact } from './artifactFiles';
let root: string, file: string;
beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'aurvetra-files-'));
  file = join(root, 'report.md');
  await writeFile(file, 'Первая версия');
});
afterEach(async () => {
  await rm(root, { recursive: true, force: true });
});
it('saves atomically and rejects stale versions', async () => {
  const doc = await readArtifact(root, file, 'id');
  const saved = await saveArtifact(root, file, 'id', doc.version, 'Новая версия');
  expect(saved.text).toBe('Новая версия');
  await expect(saveArtifact(root, file, 'id', doc.version, 'stale')).rejects.toThrow('CONFLICT');
  expect(await readFile(file, 'utf8')).toBe(saved.text);
});
it('rejects traversal, links, private names, binary data and oversized files', async () => {
  await expect(readArtifact(join(root, 'sub'), file, 'x')).rejects.toThrow();
  await symlink(file, join(root, 'alias.md'));
  await expect(readArtifact(root, join(root, 'alias.md'), 'x')).rejects.toThrow();
  await writeFile(join(root, '.env.txt'), 'x');
  await expect(readArtifact(root, join(root, '.env.txt'), 'x')).rejects.toThrow();
  await writeFile(file, 'a\0b');
  await expect(readArtifact(root, file, 'x')).rejects.toThrow('BINARY');
  await writeFile(file, Buffer.alloc(2100000));
  await expect(readArtifact(root, file, 'x')).rejects.toThrow('TOO_LARGE');
  await link(file, join(root, 'link.md'));
  await expect(readArtifact(root, file, 'x')).rejects.toThrow('UNSAFE_FILE');
});
it('receives repeated replacement events without polling', async () => {
  let resolve: () => void;
  const stop = watchArtifact(file, () => resolve());
  try {
    for (const text of ['one', 'two']) {
      const next = new Promise<void>((done) => {
        resolve = done;
      });
      await writeFile(file + '.tmp', text);
      await rename(file + '.tmp', file);
      await next;
      expect((await readArtifact(root, file, 'id')).text).toBe(text);
    }
  } finally {
    stop();
  }
});
