import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { expect, it, vi } from 'vitest';
import { listMcpApps } from '../acp/mcp-apps';
import { IntlTestWrapper } from '../i18n/test-utils';
import { CreatedOutput, createdOutput } from './CreatedOutput';

vi.mock('../acp/mcp-apps', () => ({ listMcpApps: vi.fn() }));

const success = (text: string) => ({
  status: 'success',
  value: { isError: false, content: [{ type: 'text', text }] },
});

it('launches the stored app from a restored creation result', async () => {
  const app = {
    name: 'galaxy-particles',
    uri: 'ui://apps/galaxy-particles',
    mcpServers: ['apps'],
    mimeType: 'text/html',
  };
  vi.mocked(listMcpApps).mockResolvedValue([app]);
  const launch = vi.fn().mockResolvedValue(undefined);
  const original = window.electron.launchApp;
  window.electron.launchApp = launch;
  try {
    render(
      <CreatedOutput
        name="apps__create_app"
        args={{}}
        result={success("Created app 'galaxy-particles'!")}
      />,
      {
        wrapper: IntlTestWrapper,
      }
    );
    fireEvent.click(screen.getByRole('button', { name: /Open app/i }));
    await waitFor(() => expect(launch).toHaveBeenCalledWith(app));
  } finally {
    window.electron.launchApp = original;
  }
});

it('offers a file from a successful write and ignores failures and unrelated tool output', () => {
  const args = { path: 'notes/galaxy.html' };
  const result = success('Created notes/galaxy.html (4 lines)');
  expect(createdOutput('developer__write', args, result)).toEqual({
    kind: 'artifact',
    name: args.path,
  });
  expect(createdOutput('developer__read', args, result)).toBeUndefined();
  expect(createdOutput('developer__write', args, { ...result, status: 'error' })).toBeUndefined();
  expect(
    createdOutput('developer__write', args, {
      ...result,
      value: { ...result.value, isError: true },
    })
  ).toBeUndefined();
});
