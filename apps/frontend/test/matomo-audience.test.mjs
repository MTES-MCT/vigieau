import assert from 'node:assert/strict';
import test from 'node:test';
import { JSDOM } from 'jsdom';
import { audiencePagePath, createMatomoAudience, matomoCollector } from '../client/utils/matomo-audience.ts';

function fixture(t) {
  const { window } = new JSDOM('<body></body>', { url: 'https://vigieau.test/situation?token=private#address' });
  let consent = false;
  let path = '/situation';
  const calls = [];
  const tracker = {};
  for (const method of [
    'disableCookies', 'disableQueueRequest', 'disableCampaignParameters', 'requireConsent',
    'setConsentGiven', 'setCustomUrl', 'setReferrerUrl', 'trackPageView', 'trackEvent', 'trackLink',
  ]) {
    tracker[method] = (...args) => calls.push([method, ...args]);
  }
  const collector = matomoCollector('testing', '/__consent-test/matomo/');
  const audience = createMatomoAudience(window, collector, () => consent, () => path);
  const frame = () => window.document.querySelector('iframe');
  function setConsent(value) { consent = value; audience.sync(); }
  function navigate(value) { path = value; audience.sync(); }
  function load() {
    frame().contentWindow.Matomo = { getTracker(url, id) { calls.push(['getTracker', url, id]); return tracker; } };
    frame().contentDocument.querySelector('script').dispatchEvent(new window.Event('load'));
  }
  t.after(() => { audience.stop(); window.close(); });
  return { audience, calls, frame, window, navigate, setConsent, load, collector };
}

test('uses separate fixed collectors for production and instrumented preview', () => {
  assert.deepEqual(matomoCollector('prod', '/__consent-test/matomo/'), { base: 'https://stats.beta.gouv.fr/', siteId: 70 });
  assert.equal(matomoCollector('preprod', 'https://stats.beta.gouv.fr/'), null);
  assert.equal(matomoCollector('preprod', ''), null);
  assert.deepEqual(matomoCollector('preprod', '/__consent-test/matomo/'), { base: '/__consent-test/matomo/', siteId: 1 });
  assert.equal(audiencePagePath('/donnees/commune/:code_insee()'), '/donnees/commune');
  assert.equal(audiencePagePath('/abonnements/'), '/abonnements');
  for (const unrecognized of [undefined, '/?token=private', '//foreign.test']) assert.equal(audiencePagePath(unrecognized), null);
});

test('rejects tracking inside an embedded public app even when permission exists', (t) => {
  const { window, collector, calls } = fixture(t);
  const embedded = window.document.createElement('iframe');
  window.document.body.appendChild(embedded);
  const audience = createMatomoAudience(embedded.contentWindow, collector, () => true, () => '/carte');
  audience.sync();
  assert.equal(embedded.contentDocument.querySelector('iframe'), null);
  assert.deepEqual(calls, []);
});

test('withholds the SDK and discards earlier or revoked activity, including a late load', (t) => {
  const { audience, calls, frame, window, navigate, setConsent, load } = fixture(t);
  navigate('/before');
  audience.trackSearch('65440', '65', 'particulier');
  assert.equal(frame(), null);
  setConsent(true);
  const abandoned = frame().contentDocument.querySelector('script');
  assert.equal(abandoned.src, 'https://vigieau.test/__consent-test/matomo/matomo.js');
  assert.equal(abandoned.referrerPolicy, 'no-referrer');
  navigate('/abonnements');
  setConsent(false);
  assert.equal(frame(), null);
  abandoned.dispatchEvent(new window.Event('load'));
  audience.trackOrder(false, 'particulier');
  assert.deepEqual(calls, []);

  setConsent(true);
  load();
  audience.sync();
  navigate('/abonnements');
  navigate('/stats');
  assert.deepEqual(calls.filter(([op]) => op === 'trackPageView'), [['trackPageView', '/abonnements'], ['trackPageView', '/stats']]);
  assert.deepEqual(calls.filter(([op]) => op === 'setReferrerUrl'), [['setReferrerUrl', ''], ['setReferrerUrl', 'https://vigieau.test/abonnements']]);
  assert.ok(calls.some(([op]) => op === 'disableCookies'));
  assert.ok(calls.some(([op, enabled]) => op === 'setConsentGiven' && enabled === false));
  assert.ok(!JSON.stringify(calls).includes('private'));
  setConsent(false);
  const count = calls.length;
  audience.sync();
  navigate('/situation');
  audience.trackSearch('65440', '65', 'particulier');
  audience.trackOrder(false, 'particulier');
  assert.equal(calls.length, count);
});

test('preserves aggregate events and only reports sanitized download and external destinations', (t) => {
  const { audience, calls, window, setConsent, load } = fixture(t);
  setConsent(true);
  load();
  audience.trackSearch('65440', '65', 'exploitation');
  audience.trackOrder(true, 'exploitation');
  audience.trackOrder(false, 'exploitation');
  audience.trackSearch('private', 'private', 'private');
  assert.deepEqual(calls.filter(([op]) => op === 'trackEvent'), [
    ['trackEvent', 'API CALL', 'CODE INSEE', '65440', 1],
    ['trackEvent', 'API CALL', 'CODE DEPARTEMENT', '65', 1],
    ['trackEvent', 'API CALL', 'PROFIL', 'exploitation', 1],
    ['trackEvent', 'TELECHARGEMENT ARRETE CADRE', 'PROFIL', 'exploitation', 1],
    ['trackEvent', 'TELECHARGEMENT ARRETE', 'PROFIL', 'exploitation', 1],
  ]);
  const link = window.document.createElement('a');
  window.document.body.appendChild(link);
  for (const href of ['https://elsewhere.test/private.pdf?token=private', 'https://elsewhere.test/private#private', 'mailto:private@example.test']) {
    link.href = href;
    link.dispatchEvent(new window.MouseEvent('auxclick', { bubbles: true, button: 1 }));
  }
  setConsent(false);
  link.href = 'https://elsewhere.test/after';
  link.dispatchEvent(new window.MouseEvent('auxclick', { bubbles: true, button: 1 }));
  assert.deepEqual(calls.filter(([op]) => op === 'trackLink'), [
    ['trackLink', 'https://elsewhere.test/document.pdf', 'download'],
    ['trackLink', 'https://elsewhere.test/', 'link'],
  ]);
});
