// AURVETRA: action links derived from recorded tool results, including restored chats.
import { useContext, useState } from 'react';
import { ExternalLink, FileText } from 'lucide-react';
import { listMcpApps } from '../acp/mcp-apps';
import { useIntl } from '../i18n';
import { formatAppName } from '../utils/conversionUtils';
import { OpenProjectArtifact } from './artifactContext';
import { Button } from './ui/button';

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue | undefined {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as RecordValue)
    : undefined;
}

export function createdOutput(name: string, args: unknown, result: unknown) {
  const response = record(result);
  if (!response || (response.status !== undefined && response.status !== 'success')) return;
  const payload = response.status === 'success' ? record(response.value) : response;
  if (!payload || payload.isError || !Array.isArray(payload.content)) return;
  for (const block of payload.content) {
    const content = record(block);
    if (typeof content?.text !== 'string' || content.type !== 'text') continue;
    if (name === 'apps__create_app' || name === 'create_app') {
      const app = /^Created app '([^'\r\n/\\]{1,128})'!/.exec(content.text)?.[1];
      if (app) return { kind: 'app' as const, name: app };
    }
    if (name === 'developer__write' || name === 'write') {
      const file = record(args)?.path;
      if (
        typeof file === 'string' &&
        file.length <= 1024 &&
        /\.[a-z0-9]{1,8}$/i.test(file) &&
        (content.text.startsWith(`Created ${file} (`) || content.text.startsWith(`Wrote ${file} (`))
      ) {
        return { kind: 'artifact' as const, name: file };
      }
    }
  }
  return undefined;
}

export function CreatedOutput({
  name,
  args,
  result,
  sessionId,
}: {
  name: string;
  args: unknown;
  result: unknown;
  sessionId?: string;
}) {
  const ru = useIntl().locale.startsWith('ru');
  const openArtifact = useContext(OpenProjectArtifact);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const output = createdOutput(name, args, result);
  if (!output || (output.kind === 'artifact' && !openArtifact)) return null;
  const isApp = output.kind === 'app';
  const label = isApp
    ? formatAppName(output.name)
    : (output.name.split(/[\\/]/).at(-1) ?? output.name);
  async function open() {
    if (!output) return;
    if (output.kind === 'artifact') {
      openArtifact?.(output.name);
      return;
    }
    setPending(true);
    setError('');
    try {
      const uri = `ui://apps/${output.name}`;
      const matches = (item: Awaited<ReturnType<typeof listMcpApps>>[number]) =>
        item.uri === uri && item.mcpServers?.includes('apps');
      const listed = sessionId ? await listMcpApps(sessionId).catch(() => []) : [];
      const app = listed.find(matches) ?? (await listMcpApps()).find(matches);
      if (!app) {
        setError(
          ru
            ? 'Приложение больше не найдено в списке «Приложения».'
            : 'This app is no longer in the Apps list.'
        );
        return;
      }
      await window.electron.launchApp(app);
    } catch {
      setError(
        ru
          ? 'Не удалось открыть приложение. Попробуйте снова.'
          : 'Could not launch the app. Try again.'
      );
    } finally {
      setPending(false);
    }
  }
  return (
    <div className="border-t border-border-primary px-3 py-1.5">
      <Button
        variant="outline"
        size="sm"
        disabled={pending}
        onClick={() => void open()}
        title={output.name}
      >
        {isApp ? <ExternalLink /> : <FileText />}
        {isApp
          ? ru
            ? 'Открыть приложение'
            : 'Open app'
          : ru
            ? 'Открыть в артефактах'
            : 'Open in artifacts'}
        <span className="truncate">{label}</span>
      </Button>
      {error && (
        <p role="alert" className="mt-1 text-xs text-text-danger">
          {error}
        </p>
      )}
    </div>
  );
}
