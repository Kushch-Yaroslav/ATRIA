// Modified for AURVETRA. Compatibility exports only. No event creation, storage or transport.
const ignore = (..._args: unknown[]): void => {};
export const trackEvent = ignore;
export const trackPageView = ignore;
export const trackError = ignore;
export const trackErrorWithContext = ignore;
export const trackOnboardingStarted = ignore;
export const trackOnboardingProviderSelected = ignore;
export const trackOnboardingCompleted = ignore;
export const trackOnboardingSetupFailed = ignore;
export const trackModelChanged = ignore;
export const trackSettingsTabViewed = ignore;
export const trackSettingToggled = ignore;
export const trackExtensionAdded = ignore;
export const trackExtensionEnabled = ignore;
export const trackExtensionDisabled = ignore;
export const trackExtensionDeleted = ignore;
export const trackScheduleCreated = ignore;
export const trackScheduleDeleted = ignore;
export const trackScheduleRunNow = ignore;
export const trackRecipeDeleted = ignore;
export const trackRecipeStarted = ignore;
export const trackRecipeDeeplinkCopied = ignore;
export const trackRecipeYamlCopied = ignore;
export const trackRecipeExportedToFile = ignore;
export const trackRecipeScheduled = ignore;
export const trackRecipeSlashCommandSet = ignore;
export const trackFileAttached = ignore;
export const trackVoiceDictation = ignore;
export const trackDiagnosticsOpened = ignore;
export const trackUpdateCheckStarted = ignore;
export const trackUpdateCheckCompleted = ignore;
export const trackUpdateDownloadStarted = ignore;
export const trackUpdateDownloadProgress = ignore;
export const trackUpdateDownloadCompleted = ignore;
export const trackUpdateInstallInitiated = ignore;
export function getErrorType(error: unknown): string {
  if (error instanceof Error) {
    const name = error.name || 'Error';
    const message = error.message.split('\n')[0].slice(0, 200);
    return `${name}: ${message}`;
  }
  return String(error).slice(0, 200);
}

export function getStackSummary(error: unknown): string | undefined {
  if (!(error instanceof Error) || !error.stack) {
    return undefined;
  }

  // Extract just the function/component names from the stack
  // Skip error message, take top 4 frames
  const lines = error.stack.split('\n').slice(1, 5);
  const frames = lines
    .map((line) => {
      // Match function names like "at ComponentName" or "at Object.functionName"
      const match = line.match(/at\s+([A-Za-z0-9_$.]+)/);
      return match ? match[1] : null;
    })
    .filter(Boolean);

  return frames.length > 0 ? frames.join(' > ') : undefined;
}
