import { it, expect } from 'vitest';
import { staticHtml } from './ArtifactWorkspace';
it('removes active content, refresh and resource attributes and sets restrictive CSP', () => {
  const html = staticHtml(
    '<meta http-equiv="refresh" content="0;url=https://example.org"><h1 onclick="bad()">Report</h1><img src="https://example.org/x"><script>bad()</script><iframe srcdoc="bad"></iframe><svg onload="bad()"></svg><a href="file:///etc">X</a>'
  );
  expect(html).toContain('<h1>Report</h1>');
  expect(html).toContain("default-src 'none'");
  expect(html).not.toMatch(/bad|example.org|file:|refresh|iframe|<svg/i);
});
