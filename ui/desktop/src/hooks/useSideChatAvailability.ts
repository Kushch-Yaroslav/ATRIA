// AURVETRA. Native Model Mode is a prompt policy, independent of the server transport.
import { useEffect, useState } from 'react';
import { GOOSE_SECURE_MODEL_PROVIDER_ID, secureProfileEngine } from '../secureModelProfiles';

export const pendingSideChats = new Set<string>();

export function useSideChatAvailability(provider?: string | null, model?: string | null) {
  const [managed, setManaged] = useState<string[]>([]);
  const secure = provider === GOOSE_SECURE_MODEL_PROVIDER_ID;
  useEffect(() => {
    if (secure || !provider || !window.electron?.sideChat || !window.electron.ggufList) return;
    let revision = 0;
    const refresh = async () => {
      const version = ++revision;
      try {
        const entries = await window.electron.ggufList();
        if (version === revision)
          setManaged(
            entries.flatMap(({ profile }) =>
              // The in-process GGUF loader has no gateway or scheduler.
              profile.backend !== 'native' && profile.providerId ? [profile.providerId] : []
            )
          );
      } catch {
        if (version === revision) setManaged([]);
      }
    };
    void refresh();
    window.electron.on('gguf-profiles-changed', refresh);
    return () => {
      revision++;
      window.electron.off('gguf-profiles-changed', refresh);
    };
  }, [provider, secure]);
  return (
    !!window.electron?.sideChat &&
    !!provider &&
    (secure ? !!secureProfileEngine(model) : managed.includes(provider))
  );
}
