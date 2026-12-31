import { it, expect } from 'vitest';
import { documentDisplay, withDocument } from './artifactContext';
const doc = { name: 'project/report.txt', draft: 'Анализ\n"1"', unsaved: false, conflict: false };
it('sends exact relative filename and selected text and keeps commands intact', () => {
  expect(documentDisplay(withDocument('проверь', doc))).toMatchObject({
    message: 'проверь',
    name: doc.name,
    body: doc.draft,
  });
  expect(withDocument('/clear', doc)).toBe('/clear');
  expect(withDocument('hello', null)).toBe('hello');
});
it('bounds previews and marks conflicting edits', () => {
  const wire = withDocument('read', { ...doc, conflict: true, draft: 'X'.repeat(40000) }, 4096);
  expect(wire).toContain('Do not overwrite');
  expect(documentDisplay(wire).partial).toBe(true);
  expect(wire.length).toBeLessThan(2300);
});
