// Modified by AURVETRA. One bounded set of element identities per live page.
// MCP servers are stateless and recreated for each HTTP request.
import type { Page, JSHandle, ElementHandle } from 'playwright-core';

type View = {
  text: string;
  resolve: (index: number) => Element | null;
};
const views = new WeakMap<Page, { first: number; handle: JSHandle<View> }>();
let next = 1;
const limit = 48;

export async function readView(
  page: Page,
  selector: string | undefined,
  max: number,
  html = false
) {
  const first = next;
  next += limit;
  const handle = await page.evaluateHandle(
    ({ scope, max, html, first, limit }) => {
      const root = scope ? document.querySelector(scope) : document.body;
      if (!root) throw new Error('selector-not-found');
      const interactive =
        'a[href],button,input:not([type=hidden]),textarea,select,summary,[contenteditable=true],[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[role=combobox],[tabindex="0"]';
      const describe = (el: Element) => {
        const field = el as HTMLInputElement;
        const idLabel = (el.getAttribute('aria-labelledby') || '')
          .split(/\s+/)
          .slice(0, 4)
          .map((id) => document.getElementById(id)?.textContent)
          .join(' ')
          .trim();
        const name =
          idLabel ||
          el.getAttribute('aria-label') ||
          field.labels?.[0]?.innerText ||
          (el as HTMLElement).innerText ||
          el.getAttribute('title') ||
          el.getAttribute('placeholder') ||
          el.id;
        const role =
          el.getAttribute('role') || (el.tagName === 'INPUT' ? field.type : el.localName);
        const state = ['checked', 'expanded', 'selected', 'pressed', 'disabled'].filter(
          (k) => el.getAttribute('aria-' + k) === 'true'
        );
        if (field.checked) state.push('checked');
        if (el.matches(':disabled')) state.push('disabled');
        return [role, name, ...state]
          .filter(Boolean)
          .join(' ')
          .replace(/\s+/g, ' ')
          .trim()
          .slice(0, 125);
      };
      const nodes: Element[] = [];
      if (root.matches(interactive)) nodes.push(root);
      const matches = root.querySelectorAll(interactive);
      for (let i = 0; i < Math.min(matches.length, 500) && nodes.length < limit; i++) {
        const el = matches[i];
        if (
          el.getClientRects().length &&
          el.checkVisibility({ visibilityProperty: true, opacityProperty: true })
        )
          nodes.push(el);
      }
      const labels = nodes.map(describe);
      const graphics = ['canvas', 'svg', 'video'].filter(
        (tag) => root.matches(tag) || root.querySelector(tag)
      );
      const lines = [
        'Untrusted page data',
        location.href.slice(0, 380),
        document.title.slice(0, 140),
        ...labels.map((s, i) => '@' + (first + i) + ' ' + s),
        nodes.length === limit || matches.length > 500 ? '[scope to see more controls]' : '',
        graphics.length
          ? 'Graphics: ' + graphics.join(', ') + ' (request screenshot for pixels)'
          : '',
        ((root as HTMLElement).innerText ?? root.textContent ?? '').trim(),
        html ? '--- HTML (bounded) ---\n' + root.outerHTML.slice(0, max + 1) : '',
      ];
      const out = lines.filter(Boolean).join('\n');
      return {
        text: out.length > max ? out.slice(0, max - 13) + '\n[truncated]' : out,
        resolve: (i: number) => {
          const el = nodes[i];
          return el?.isConnected && el.ownerDocument === document && labels[i] === describe(el)
            ? el
            : null;
        },
      };
    },
    { scope: selector, max, first, limit, html }
  );
  const text = await handle.evaluate((view) => view.text);
  const old = views.get(page);
  views.set(page, { first, handle });
  await old?.handle.dispose().catch(() => {});
  return text;
}

export async function withTarget<T>(
  page: Page,
  selector: string,
  fn: (element: ElementHandle<Element>) => Promise<T>
) {
  let element: ElementHandle<Element> | null = null;
  if (selector.startsWith('@')) {
    const view = views.get(page);
    const index = Number(selector.slice(1)) - (view?.first ?? 0);
    if (view && /^@\d+$/.test(selector) && index >= 0 && index < limit) {
      const handle = await view.handle
        .evaluateHandle((v, i) => v.resolve(i), index)
        .catch(() => null);
      element = handle?.asElement() ?? null;
      if (!element) await handle?.dispose();
    }
    if (!element) throw new Error('Stale reference. Use browser_read for current controls.');
  } else {
    element = await page.waitForSelector(selector, {
      state: 'attached',
      timeout: 3500,
      strict: true,
    });
    if (!element) throw new Error('Selector not found. Use browser_read.');
  }
  try {
    return await fn(element);
  } finally {
    await element.dispose().catch(() => {});
  }
}

// A dispatched click alone says nothing about the application outcome.
export async function observeClick(page: Page, dispatch: () => Promise<void>) {
  const before = await page.evaluate(() => ({
    url: location.href,
    text: document.body.innerText.slice(0, 1600),
  }));
  await dispatch();
  try {
    await page
      .waitForFunction(
        (prev) => {
          if (location.href !== prev.url) return true;
          const status = document.querySelector('[role=status],[aria-live=polite]');
          if (status && !status.textContent?.trim()) return false;
          return document.body.innerText.slice(0, 1600) !== prev.text;
        },
        before,
        { timeout: 650, polling: 75 }
      )
      .then((h) => h.dispose());
    return (
      'Click dispatched. Observed page after action\n' + (await readView(page, undefined, 950))
    );
  } catch {
    return 'Click dispatched. Change unconfirmed. Check with browser_read or screenshot before repeating.';
  }
}
