// Modified for AURVETRA: cover distinct project and format errors.
import { it, expect } from 'vitest';
import { artifactError, staticHtml } from './ArtifactWorkspace';
it('removes active content, refresh and resource attributes and sets restrictive CSP', () => {
  const html = staticHtml(
    '<meta http-equiv="refresh" content="0;url=https://example.org"><h1 onclick="bad()">Report</h1><img src="https://example.org/x"><script>bad()</script><iframe srcdoc="bad"></iframe><svg onload="bad()"></svg><a href="file:///etc">X</a>'
  );
  expect(html).toContain('<h1>Report</h1>');
  expect(html).toContain("default-src 'none'");
  expect(html).not.toMatch(/bad|example.org|file:|refresh|iframe|<svg/i);
});

it('explains a project boundary without blaming the HTML format', () => {
  const message = artifactError(
    new Error("Error invoking remote method 'artifact': Error: OUTSIDE_PROJECT"),
    '/work/downloads',
    true
  );
  expect(message).toContain('/work/downloads');
  expect(message).toContain('кнопку с папкой');
  expect(message).not.toMatch(/OUTSIDE_PROJECT|формат/);
});

it('explains unsupported formats and limits in MB', () => {
  const message = artifactError(new Error('TOO_LARGE'), '/work', true);
  expect(message).toContain('HTML');
  expect(message).toContain('2 МБ');
  expect(message).toContain('16 МБ');
  expect(message).not.toContain('МиБ');
});
