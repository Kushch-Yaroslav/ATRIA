// Modified by AURVETRA. Shared by the authenticated Electron bridge and Chromium.
type AxNode = {
  ignored?: boolean;
  role?: { value?: string };
  name?: { value?: string };
  properties?: { name: string; value?: { value?: unknown } }[];
};
type Command = (
  method: 'Accessibility.getFullAXTree' | 'Page.getLayoutMetrics' | 'Page.captureScreenshot',
  params?: Record<string, unknown>
) => Promise<unknown>;
export type EvidenceRequest =
  | { kind: 'accessibility' }
  | {
      kind: 'document';
      rect?: { x: number; y: number; width: number; height: number };
      maxEdge: number;
    };

export async function collectEvidence(send: Command, request: EvidenceRequest, dpr: number) {
  if (request.kind === 'accessibility') {
    // Never forward raw AX nodes. In particular, textbox values can contain passwords.
    const { nodes } = (await send('Accessibility.getFullAXTree', { depth: 8 })) as {
      nodes: AxNode[];
    };
    const lines: string[] = [];
    for (const node of nodes) {
      const role = node.role?.value;
      if (
        node.ignored ||
        !role ||
        ['none', 'generic', 'InlineTextBox', 'StaticText', 'LineBreak'].includes(role)
      )
        continue;
      const states = (node.properties ?? [])
        .filter((p) => ['disabled', 'checked', 'expanded', 'selected', 'required'].includes(p.name))
        .map((p) => p.name + '=' + String(p.value?.value).slice(0, 8));
      lines.push(
        [role, node.name?.value?.replace(/\s+/g, ' ').slice(0, 120), ...states]
          .filter(Boolean)
          .join(' ')
      );
      if (lines.length >= 100) {
        lines.push('[limit]');
        break;
      }
    }
    return { text: lines.join('\n') };
  }
  if (request.kind !== 'document') throw new Error('Unknown evidence request');
  const metrics = (await send('Page.getLayoutMetrics')) as {
    cssContentSize: { width: number; height: number };
  };
  const { x, y, width, height } = request.rect ?? {
    x: 0,
    y: 0,
    width: metrics.cssContentSize.width,
    height: metrics.cssContentSize.height,
  };
  if (
    ![x, y, width, height, request.maxEdge, dpr].every(Number.isFinite) ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1 ||
    width * height > 32_000_000 ||
    Math.max(width, height) > 32768 ||
    request.maxEdge < 128 ||
    request.maxEdge > 4096
  )
    throw new Error(
      'Invalid or oversized document capture. Use a smaller element or viewport crop.'
    );
  const { data } = (await send('Page.captureScreenshot', {
    format: 'jpeg',
    quality: 80,
    captureBeyondViewport: true,
    fromSurface: true,
    clip: {
      x,
      y,
      width,
      height,
      scale: Math.min(1, request.maxEdge / Math.max(width, height)) / Math.max(1, dpr),
    },
  })) as { data: string };
  if (!data || data.length > 10_000_000)
    throw new Error('Image unavailable or too large. Use a smaller crop.');
  return { mime: 'image/jpeg', data, width, height };
}
