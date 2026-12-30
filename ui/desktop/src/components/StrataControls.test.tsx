// AURVETRA. Side Chat operates on the main profile and never clears messages.
import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'react-intl';
import { expect, it, vi } from 'vitest';
import { SideStrataControls } from './StrataControls';

it('shows live slots, rejects unsupported Muse MTP, and protects a busy generation', async () => {
  const apply = vi.fn().mockRejectedValue(Error('GGUF:runtimeBusy'));
  const old = {
    on: window.electron.on,
    off: window.electron.off,
    ggufList: window.electron.ggufList,
    ggufApplyStrata: window.electron.ggufApplyStrata,
  };
  const profile = {
    id: 'original',
    name: 'Muse',
    providerId: 'main',
    engine: 'strata',
    parallel: 1,
    acceleration: 'dflash2',
  };
  const strata = { muse: true, qwen: false, mode: 'dflash2', mtp: false, dflash2: true };
  Object.assign(window.electron, {
    ...old,
    on: vi.fn(),
    off: vi.fn(),
    ggufList: vi.fn().mockResolvedValue([
      { profile: { ...profile, id: 'other', providerId: 'second' }, strata },
      { profile, strata },
    ]),
    ggufApplyStrata: apply,
  });
  try {
    const view = render(
      <IntlProvider locale="en">
        <SideStrataControls
          provider="main"
          runtime={{
            phase: 'ready',
            profileId: 'original',
            activeAcceleration: 'dflash2',
            actualParallel: 1,
          }}
        />
      </IntlProvider>
    );
    expect(await screen.findByRole('status')).toHaveTextContent('DFlash-2 · Slots 1');
    expect(screen.getByRole('option', { name: /MTP.*unsupported/ })).toBeDisabled();
    const button = screen.getByRole('button', { name: /Apply and restart/ });
    expect(button).toBeDisabled();
    fireEvent.change(screen.getByRole('combobox'), { target: { value: 'off' } });
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(button);
    expect(apply).toHaveBeenCalledWith('original', 'off', 2);
    expect(await screen.findByRole('alert')).toHaveTextContent('Wait for generation');
    view.unmount();
  } finally {
    Object.assign(window.electron, old);
  }
});
