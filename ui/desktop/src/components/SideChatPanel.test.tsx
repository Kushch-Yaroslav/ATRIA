// AURVETRA
import { render, fireEvent, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { it, expect, vi } from 'vitest';
import { SideChatPanel } from './SideChatPanel';
import type { SideRequest, SideState } from '../sideChat';
const request = vi.hoisted(() => vi.fn());
vi.mock('../acp/acpConnection', () => ({
  getAcpClient: async () => ({ connection: { agent: { request } } }),
}));
vi.mock('../hooks/useManagedGgufState', () => ({
  useManagedGgufState: () => ({ phase: 'ready' }),
}));
it('refreshes the snapshot, shows only this session, requires confirmation and never stops on close', async () => {
  const previous = window.electron.sideChat;
  const states: Record<string, SideState> = {
    a: { phase: 'idle', turns: [] },
    b: {
      phase: 'idle',
      turns: [
        { question: 'other', answer: '**persisted** ![private](https://example.invalid/test)' },
      ],
    },
  };
  const invoke = vi.fn(async (r: SideRequest) => {
    if (r.action === 'send')
      states[r.sessionId] = { phase: 'waiting', turns: [{ question: r.question, answer: '' }] };
    if (r.action === 'clear') states[r.sessionId] = { phase: 'idle', turns: [] };
    return states[r.sessionId];
  });
  window.electron.sideChat = invoke;
  request.mockResolvedValue({ provider: 'test', fragments: ['read-only'] });
  const close = vi.fn();
  const panel = (id: string) => (
    <IntlProvider locale="en">
      <SideChatPanel key={id} sessionId={id} provider="test" close={close} />
    </IntlProvider>
  );
  const view = render(panel('a'));
  try {
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Explain' } });
    fireEvent.click(screen.getByLabelText('Send'));
    expect(await screen.findByText(/Waiting for the model/)).toBeTruthy();
    expect(request).toHaveBeenCalledWith('_local_ai/side_snapshot', {
      sessionId: 'a',
      question: 'Explain',
    });
    fireEvent.click(screen.getByLabelText('Close'));
    expect(close).toHaveBeenCalled();
    expect(invoke.mock.calls.some(([r]) => r.action === 'stop')).toBe(false);
    view.rerender(panel('b'));
    expect((await screen.findByText('persisted')).tagName).toBe('STRONG');
    expect(screen.queryByText('Explain')).toBeNull();
    expect(view.container.querySelector('img')).toBeNull();
    fireEvent.click(screen.getByLabelText('Clear Side Chat'));
    expect(states.b.turns.length).toBe(1);
    fireEvent.click(screen.getByText('Clear Side Chat'));
    await waitFor(() => expect(states.b.turns.length).toBe(0));
    expect(states.a.phase).toBe('waiting');
  } finally {
    view.unmount();
    window.electron.sideChat = previous;
  }
});
