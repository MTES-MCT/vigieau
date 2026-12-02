import { useServiceConsent } from '../composables/useServiceConsent';
import { startSentryDiagnostics } from '../../../../global_shared/browser/sentry-diagnostics.mjs';

export default defineNuxtPlugin((nuxtApp) => {
  const config = useRuntimeConfig().public;
  if (!String(config.sentryDsn || '').trim()) return;

  const { allowed } = useServiceConsent();
  watch(() => allowed('sentry'), async (enabled, previous, onCleanup) => {
    if (!enabled) return;
    let cancelled = false;
    let stop: (() => void) | undefined;
    onCleanup(() => { cancelled = true; stop?.(); });
    const sdk = await import('@sentry/vue');
    if (cancelled || !allowed('sentry')) return;
    stop = startSentryDiagnostics({ sdk, nuxtApp, config, allowed: () => allowed('sentry'), initialLoad: previous === undefined });
  }, { immediate: true, flush: 'sync' });
});
