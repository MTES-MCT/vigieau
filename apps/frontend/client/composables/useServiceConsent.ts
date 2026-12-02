import { computed, readonly, ref, shallowRef } from 'vue';
import { services } from '../data/optional-services.ts';

export type OptionalService = 'matomo' | 'sentry' | 'tally';
type Choices = Partial<Record<OptionalService, boolean>>;
interface Decision { version: 1; savedAt: number; choices: Choices }

const storageKey = 'vigieau:service-consent:v1';

function expiresAt(time: number): number {
  const expiry = new Date(time);
  const day = expiry.getUTCDate();
  expiry.setUTCDate(1);
  expiry.setUTCMonth(expiry.getUTCMonth() + 7);
  expiry.setUTCDate(0);
  expiry.setUTCDate(Math.min(day, expiry.getUTCDate()));
  return expiry.getTime();
}

function valid(decision: Decision | null, now: number): boolean {
  return decision?.version === 1 && Number.isSafeInteger(decision.savedAt)
    && decision.savedAt <= now && now < expiresAt(decision.savedAt)
    && services.every(({ id }) => typeof decision.choices?.[id] === 'boolean');
}

export function createServiceConsent(browser?: Window) {
  const topLevel = !!browser && browser.self === browser.top;
  const decision = shallowRef<Decision | null>(null);
  const preferencesOpen = ref(false);
  const requestedService = ref<string>();
  const needsDecision = computed(() => topLevel && !decision.value);
  let timer: number | undefined;
  let memoryOnly = false;

  function schedule() {
    if (!browser) return;
    browser.clearTimeout(timer);
    if (decision.value) {
      const remaining = expiresAt(decision.value.savedAt) - Date.now();
      timer = browser.setTimeout(refresh, Math.min(remaining, 2_147_483_647));
    }
  }

  function refresh() {
    if (!topLevel || !browser) return;
    let candidate = decision.value;
    let stored: string | null = null;
    if (!memoryOnly) {
      try {
        stored = browser.localStorage.getItem(storageKey);
        candidate = stored ? JSON.parse(stored) : null;
      } catch {
        candidate = null;
      }
    }
    const previous = decision.value;
    if (!valid(candidate, Date.now())) {
      decision.value = null;
      if (stored !== null) {
        try {
          if (browser.localStorage.getItem(storageKey) === stored) browser.localStorage.removeItem(storageKey);
        } catch { /* The browser may only allow reading. */ }
      }
    } else if (candidate?.savedAt !== previous?.savedAt || services.some(({ id }) => candidate?.choices[id] !== previous?.choices[id])) {
      decision.value = candidate;
    }
    schedule();
  }

  function save(choices: Choices) {
    if (!topLevel || !browser) return;
    const record: Decision = { version: 1, savedAt: Date.now(), choices: {} };
    for (const { id } of services) record.choices[id] = choices[id] === true;
    try {
      browser.localStorage.setItem(storageKey, JSON.stringify(record));
      memoryOnly = false;
    } catch {
      // A full store may still allow the previous (possibly more permissive) choice to be removed.
      try { browser.localStorage.removeItem(storageKey); } catch { /* Storage is unavailable. */ }
      memoryOnly = true;
    }
    decision.value = record;
    preferencesOpen.value = false;
    schedule();
  }

  function allowed(service: OptionalService): boolean {
    return topLevel && valid(decision.value, Date.now()) && decision.value?.choices[service] === true
      && services.some(({ id }) => id === service);
  }

  function openPreferences(service?: string) {
    if (!topLevel) return;
    requestedService.value = service;
    preferencesOpen.value = true;
  }

  function onStorage(event: StorageEvent) {
    if (event.key === null || event.key === storageKey) {
      memoryOnly = false;
      refresh();
    }
  }

  function onPreferencesRequest(event: Event) {
    openPreferences((event as CustomEvent).detail);
  }

  if (topLevel && browser) {
    refresh();
    browser.addEventListener('storage', onStorage);
    browser.addEventListener('pageshow', refresh);
    browser.addEventListener('focus', refresh);
    browser.document.addEventListener('visibilitychange', refresh);
    browser.addEventListener('vigieau:cookie-preferences', onPreferencesRequest);
  }

  function dispose() {
    if (!topLevel || !browser) return;
    browser.clearTimeout(timer);
    browser.removeEventListener('storage', onStorage);
    browser.removeEventListener('pageshow', refresh);
    browser.removeEventListener('focus', refresh);
    browser.document.removeEventListener('visibilitychange', refresh);
    browser.removeEventListener('vigieau:cookie-preferences', onPreferencesRequest);
  }

  return {
    topLevel, needsDecision, allowed, save, openPreferences, dispose,
    preferencesOpen: readonly(preferencesOpen), requestedService: readonly(requestedService),
    closePreferences: () => { preferencesOpen.value = false; },
  };
}

let instance: ReturnType<typeof createServiceConsent> | undefined;
export function useServiceConsent() {
  if (typeof window === 'undefined') return createServiceConsent();
  return instance ??= createServiceConsent(window);
}

if (import.meta.hot) import.meta.hot.dispose(() => instance?.dispose());
