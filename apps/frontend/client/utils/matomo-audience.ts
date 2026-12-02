interface MatomoTracker {
  disableCookies: () => void;
  disableQueueRequest: () => void;
  disableCampaignParameters: () => void;
  requireConsent: () => void;
  setConsentGiven: (enableCookies: boolean) => void;
  setCustomUrl: (url: string) => void;
  setReferrerUrl: (url: string) => void;
  trackPageView: (title: string) => void;
  trackEvent: (category: string, action: string, name: string, value: number) => void;
  trackLink: (url: string, type: 'download' | 'link') => void;
}

interface TrackerWindow extends Window {
  Matomo?: { getTracker: (endpoint: string, siteId: number) => MatomoTracker };
}

export function matomoCollector(environment: string, testCollector: string) {
  if (environment === 'prod') {
    return { base: 'https://stats.beta.gouv.fr/', siteId: 70 };
  }
  if (testCollector === '/__consent-test/matomo/') {
    return { base: testCollector, siteId: 1 };
  }
  return null;
}

// Use the router's declared pattern, never a visitor's URL, query or fragment.
export function audiencePagePath(routePattern?: string): string | null {
  if (!routePattern?.startsWith('/') || routePattern.startsWith('//')) return null;
  const path = routePattern.split('/:')[0].replace(/\/+$/, '') || '/';
  return /^\/[a-z0-9/-]*$/i.test(path) ? path : null;
}

const profiles = ['particulier', 'collectivite', 'entreprise', 'exploitation'];
const fileExtension = /\.(pdf|docx?|xlsx?|pptx?|csv|zip|geojson|pmtiles|png)$/i;

export function createMatomoAudience(
  win: Window,
  collector: ReturnType<typeof matomoCollector>,
  allowed: () => boolean,
  currentPage: () => string | null,
) {
  let frame: HTMLIFrameElement | null = null;
  let tracker: MatomoTracker | undefined;
  let lastPage: string | null = null;

  function active() {
    return win.self === win.top && allowed();
  }

  function record(action: (sdk: MatomoTracker, page: string) => void) {
    const page = currentPage();
    if (!tracker || !active() || !page) return;
    try {
      action(tracker, page);
    } catch {
      // A broken or blocked tracker must never interrupt a search or a download.
      stop();
    }
  }

  function trackCurrentPage() {
    record((sdk, path) => {
      if (path === lastPage) return;
      sdk.setCustomUrl(win.location.origin + path);
      sdk.setReferrerUrl(lastPage ? win.location.origin + lastPage : '');
      sdk.trackPageView(path);
      lastPage = path;
    });
  }

  function trackLink(event: MouseEvent) {
    if (event.defaultPrevented || event.button !== (event.type === 'auxclick' ? 1 : 0)) return;
    const link = (event.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null;
    if (!link || !['http:', 'https:'].includes(link.protocol)) return;
    const extension = fileExtension.exec(link.pathname)?.[1].toLowerCase();
    record((sdk) => {
      if (extension || link.hasAttribute('download')) {
        // File paths may include identifiers or signatures. Retain the host and format.
        sdk.trackLink(link.origin + '/document' + (extension ? '.' + extension : ''), 'download');
      } else if (link.origin !== win.location.origin) {
        sdk.trackLink(link.origin + '/', 'link');
      }
    });
  }

  function stop() {
    win.document.removeEventListener('click', trackLink);
    win.document.removeEventListener('auxclick', trackLink);
    try {
      tracker?.requireConsent();
    } catch {
      // The SDK may already be detached.
    }
    tracker = undefined;
    lastPage = null;
    // Removing the SDK's own document also cancels its pending timers and listeners.
    frame?.remove();
    frame = null;
  }

  function sync() {
    if (!collector || !active()) {
      stop();
      return;
    }
    if (frame) {
      trackCurrentPage();
      return;
    }

    const child = win.document.createElement('iframe');
    child.hidden = true;
    child.tabIndex = -1;
    child.title = 'Mesure d’audience';
    child.setAttribute('aria-hidden', 'true');
    child.referrerPolicy = 'no-referrer';
    frame = child;
    win.document.body.appendChild(child);
    const doc = child.contentDocument;
    if (!doc) {
      stop();
      return;
    }

    const policy = doc.createElement('meta');
    policy.name = 'referrer';
    policy.content = 'no-referrer';
    doc.head.appendChild(policy);

    const base = new URL(collector.base, win.location.origin);
    const script = doc.createElement('script');
    script.src = new URL('matomo.js', base).href;
    script.referrerPolicy = 'no-referrer';
    script.onload = () => {
      if (frame !== child) return;
      const sdk = (child.contentWindow as TrackerWindow | null)?.Matomo;
      if (!active() || !sdk) {
        stop();
        return;
      }
      try {
        tracker = sdk.getTracker(new URL('matomo.php', base).href, collector.siteId);
        tracker.disableCookies();
        tracker.disableQueueRequest();
        tracker.disableCampaignParameters();
        tracker.requireConsent();
        tracker.setConsentGiven(false);
        win.document.addEventListener('click', trackLink);
        win.document.addEventListener('auxclick', trackLink);
        trackCurrentPage();
      } catch {
        stop();
      }
    };
    script.onerror = () => { if (frame === child) stop(); };
    doc.head.appendChild(script);
  }

  function trackSearch(commune: string | undefined, department: string | null | undefined, profile: string) {
    record((sdk) => {
      if (commune && /^(?:\d{2}|2[AB])\d{3}$/.test(commune)) {
        sdk.trackEvent('API CALL', 'CODE INSEE', commune, 1);
      }
      if (department && /^(?:\d{2}|2[AB]|9[78]\d)$/.test(department)) {
        sdk.trackEvent('API CALL', 'CODE DEPARTEMENT', department, 1);
      }
      if (profiles.includes(profile)) sdk.trackEvent('API CALL', 'PROFIL', profile, 1);
    });
  }

  function trackOrder(framework: boolean, profile: string) {
    if (!profiles.includes(profile)) return;
    record((sdk) => {
      const category = framework ? 'TELECHARGEMENT ARRETE CADRE' : 'TELECHARGEMENT ARRETE';
      sdk.trackEvent(category, 'PROFIL', profile, 1);
    });
  }

  return { sync, stop, trackSearch, trackOrder };
}
