import { expect, it } from 'vitest';
import { artifactLanguage, formatArtifact } from './ArtifactSourceEditor';

it('resolves language modes for supported source formats', () => {
  const formats =
    'md markdown html htm css less scss js jsx ts tsx cjs cts mjs mts cjsx mjsx ctsx mtsx json jsonl svg rs py rb php java kt sh go swift cpp c h hpp toml yaml yml xml sql tex vue svelte'.split(
      ' '
    );
  for (const ext of formats) expect(artifactLanguage(ext), ext).toBeDefined();
});

it('formats JSON and preserves the structure of embedded HTML', async () => {
  expect(await formatArtifact('json', '{"a":1,"b":[true]}')).toBe(
    JSON.stringify({ a: 1, b: [true] }, null, 2) + '\n'
  );
  const html = await formatArtifact(
    'html',
    '<html><head><style>body{margin:0;color:red}</style></head><body><p>Hi <b>there</b>!</p></body></html>'
  );
  expect(html).toContain('margin: 0;');
  expect(html.replace(/\s+/g, '')).toContain('<p>Hi<b>there</b>!</p>');
  expect(html.split('\n').length).toBeGreaterThan(5);
});
