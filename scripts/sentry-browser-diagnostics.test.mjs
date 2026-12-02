import assert from 'node:assert/strict';
import test from 'node:test';
import { diagnosticEnvelope } from '../global_shared/browser/sentry-diagnostics.mjs';

const origin = 'https://vigieau.example';
const config = { origin, release: 'build', environment: 'test' };
const id = 'a'.repeat(32);
const sensitive = 'sensitive-test-token';
const metadata = { event_id: id, timestamp: 100, user: { email: sensitive }, request: { url: sensitive }, breadcrumbs: [sensitive], extra: { detail: sensitive } };

test('error envelopes include only the exception class and locations in our compiled code', () => {
  const event = { ...metadata, exception: { values: [{ type: 'TypeError', value: sensitive, mechanism: { data: sensitive }, stacktrace: { frames: [
    { filename: `${origin}/_nuxt/component.js?secret=${sensitive}`, lineno: 8, colno: 18, function: sensitive },
    { filename: `https://remote.test/${sensitive}` }, { filename: `${origin}/abonnements?token=${sensitive}` },
  ] } }] } };
  const safe = diagnosticEnvelope([{ trace: { transaction: sensitive } }, [[{ type: 'event' }, event], [{ type: 'attachment' }, sensitive]]], config);
  assert.deepEqual(safe[1][0][1].exception.values[0], { type: 'TypeError', value: 'Application error', stacktrace: { frames: [{ filename: `${origin}/_nuxt/component.js`, in_app: true, lineno: 8, colno: 18 }] } });
  assert.equal(safe[1].length, 1);
  assert.ok(!JSON.stringify(safe).includes(sensitive));
});

test('performance includes the sampled duration but never resource spans, routes, or a dynamic sampling context', () => {
  const event = { ...metadata, type: 'transaction', transaction: sensitive, start_timestamp: 95, contexts: { trace: { trace_id: id, span_id: 'b'.repeat(16), op: 'navigation', data: { address: sensitive } } }, spans: [sensitive] };
  const safe = diagnosticEnvelope([{ trace: { transaction: sensitive } }, [[{ type: 'transaction' }, event]]], config);
  assert.equal(safe[1][0][1].transaction, 'navigation');
  assert.equal(safe[1][0][1].timestamp - safe[1][0][1].start_timestamp, 5);
  assert.ok(!JSON.stringify(safe).includes(sensitive));
  for (const type of ['profile', 'replay_event', 'session', 'client_report', 'log']) {
    assert.equal(diagnosticEnvelope([{}, [[{ type }, event]]], config), null);
  }
});

test('withdrawal aborts active requests and permanently invalidates the previous transport', async (t) => {
  const { startSentryDiagnostics } = await import('../global_shared/browser/sentry-diagnostics.mjs');
  let consent = true;
  let transport;
  let client;
  let sendAfterScheduling;
  const noop = () => {};
  const sdk = {
    getCurrentScope: () => ({ getClient: () => client, setClient: noop }),
    init(options) {
      transport = options.transport({});
      client = { getOptions: () => options, close: noop };
      return client;
    },
    globalHandlersIntegration: noop,
    dedupeIntegration: noop,
    makeFetchTransport(_options, request) {
      sendAfterScheduling = request;
      return { flush: noop, send: () => request('https://sentry.example', {}) };
    },
  };
  const nuxtApp = { hook: () => noop, $router: { beforeEach: () => noop, afterEach: () => noop } };
  t.mock.method(globalThis, 'fetch', (_url, init) => {
    assert.equal(init.credentials, 'omit');
    assert.equal(init.referrerPolicy, 'no-referrer');
    return new Promise((_resolve, reject) => init.signal.addEventListener('abort', () => reject(new Error('aborted'))));
  });
  const previous = globalThis.window;
  globalThis.window = { location: { origin } };
  t.after(() => { if (previous === undefined) delete globalThis.window; else globalThis.window = previous; });
  const stop = startSentryDiagnostics({ sdk, nuxtApp, config: {}, allowed: () => consent, initialLoad: false });
  const event = [{}, [[{ type: 'event' }, { ...metadata, exception: { values: [{ type: 'TypeError' }] } }]]];
  const inFlight = transport.send(event);
  consent = false;
  assert.deepEqual(await transport.send(event), {});
  await assert.rejects(sendAfterScheduling('https://sentry.example', {}), /Consent expired/);
  stop();
  await assert.rejects(inFlight, /aborted/);
  consent = true;
  assert.deepEqual(await transport.send(event), {});
  assert.equal(fetch.mock.callCount(), 1);
});
