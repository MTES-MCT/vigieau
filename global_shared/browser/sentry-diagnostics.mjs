// The two Nuxt applications send the same limited diagnostic payloads.
const knownErrors = new Set([
  'Error', 'TypeError', 'RangeError', 'ReferenceError', 'SyntaxError', 'URIError',
  'FetchError', 'AbortError', 'NetworkError', 'ChunkLoadError', 'UnhandledRejection',
]);

function isIdentifier(value, length) {
  return typeof value === 'string' && value.length === length && /^[a-f0-9]+$/i.test(value);
}

function applicationFrame(frame, origin) {
  try {
    const file = new URL(frame.filename, origin);
    if (file.origin !== origin || !/^\/_nuxt\/[\w.-]+\.js$/.test(file.pathname)) return [];
    return [{
      filename: origin + file.pathname,
      in_app: true,
      ...(Number.isInteger(frame.lineno) && { lineno: frame.lineno }),
      ...(Number.isInteger(frame.colno) && { colno: frame.colno }),
    }];
  } catch {
    return [];
  }
}

export function diagnosticEnvelope(envelope, { origin, release, environment }) {
  const [, items] = envelope;
  const safeItems = [];
  for (const [header, event] of items) {
    if (!isIdentifier(event?.event_id, 32) || !Number.isFinite(event.timestamp)) continue;
    const base = { event_id: event.event_id, timestamp: event.timestamp, platform: 'javascript', release, environment };
    if (header.type === 'event' && event.exception?.values?.length) {
      const values = event.exception.values.map((exception) => ({
        type: knownErrors.has(exception.type) ? exception.type : 'Error',
        value: 'Application error',
        stacktrace: { frames: (exception.stacktrace?.frames ?? []).flatMap(frame => applicationFrame(frame, origin)) },
      }));
      safeItems.push([{ type: 'event' }, { ...base, level: 'error', exception: { values } }]);
    } else if (header.type === 'transaction') {
      const trace = event.contexts?.trace;
      if (!['pageload', 'navigation'].includes(trace?.op)
        || !isIdentifier(trace.trace_id, 32) || !isIdentifier(trace.span_id, 16)
        || !Number.isFinite(event.start_timestamp)) continue;
      safeItems.push([{ type: 'transaction' }, {
        ...base,
        type: 'transaction',
        transaction: trace.op,
        start_timestamp: event.start_timestamp,
        contexts: { trace: { op: trace.op, trace_id: trace.trace_id, span_id: trace.span_id } },
        spans: [],
      }]);
    }
  }
  // The original envelope header can itself contain a raw transaction URL.
  return safeItems.length ? [{ event_id: safeItems[0][1].event_id }, safeItems] : null;
}

export function startSentryDiagnostics({ sdk, nuxtApp, config, allowed, initialLoad }) {
  const abort = new AbortController();
  const active = () => !abort.signal.aborted && allowed();
  const scope = sdk.getCurrentScope();
  const release = String(config.sentryRelease || '').trim() || undefined;
  const environment = String(config.sentryEnv || config.appEnv || 'local');
  const rate = Number(config.sentryTracesSampleRate ?? 0.1);
  const client = sdk.init({
    dsn: config.sentryDsn, release, environment,
    // BrowserSession, HTTP context, breadcrumbs and Vue component props stay outside this profile.
    defaultIntegrations: [sdk.globalHandlersIntegration(), sdk.dedupeIntegration()],
    sendDefaultPii: false,
    sendClientReports: false,
    enableLogs: false,
    enableMetrics: false,
    tracePropagationTargets: [],
    tracesSampleRate: Number.isFinite(rate) ? Math.min(1, Math.max(0, rate)) : 0,
    transport(options) {
      const transport = sdk.makeFetchTransport(options, (url, init) => {
        if (!active()) return Promise.reject(new Error('Consent expired'));
        return fetch(url, { ...init, signal: abort.signal, credentials: 'omit', referrerPolicy: 'no-referrer', keepalive: false });
      });
      return {
        flush: transport.flush,
        send(envelope) {
          if (!active()) return Promise.resolve({});
          const safe = diagnosticEnvelope(envelope, { origin: window.location.origin, release, environment });
          return safe ? transport.send(safe) : Promise.resolve({});
        },
      };
    },
  });
  const stopError = nuxtApp.hook('vue:error', error => {
    if (active()) sdk.captureException(error);
  });
  // Only measure elapsed navigation time. Automatic browser tracing would also collect resource URLs.
  const clock = () => (performance.timeOrigin + performance.now()) / 1000;
  const report = (op, startTime) => {
    if (active()) {
      const span = sdk.startInactiveSpan({ name: op, op, startTime, forceTransaction: true, parentSpan: null });
      span.end(clock());
    }
  };
  const navigationTimes = new WeakMap();
  const stopBefore = nuxtApp.$router.beforeEach(to => {
    if (active()) navigationTimes.set(to, clock());
  });
  const stopAfter = nuxtApp.$router.afterEach((to, _from, failure) => {
    const start = navigationTimes.get(to);
    if (start !== undefined && !failure) requestAnimationFrame(() => report('navigation', start));
  });
  const loaded = () => report('pageload', performance.timeOrigin / 1000);
  if (initialLoad) {
    if (document.readyState === 'complete') loaded();
    else window.addEventListener('load', loaded, { once: true, signal: abort.signal });
  }
  return () => {
    abort.abort();
    stopBefore();
    stopAfter();
    stopError();
    if (scope.getClient() === client) scope.setClient(undefined);
    if (client) {
      client.getOptions().enabled = false;
      void client.close();
    }
  };
}
