import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { createServiceConsent } from '../client/composables/useServiceConsent.ts';
import { createServiceConsent as createAdminConsent } from '../../frontend-admin/client/composables/useServiceConsent.ts';

const key = 'vigieau:service-consent:v1';
const yes = { matomo: true, sentry: true, tally: true };

function browser(storage = new Map(), embedded = false) {
  const win = new EventTarget();
  win.document = new EventTarget();
  win.self = win;
  win.top = embedded ? {} : win;
  win.localStorage = {
    getItem: (key) => storage.get(key) ?? null,
    setItem: (key, value) => storage.set(key, value),
    removeItem: (key) => storage.delete(key),
  };
  win.setTimeout = (fn, delay) => { win.wake = fn; win.delay = delay; return 1; };
  win.clearTimeout = () => { win.wake = undefined; };
  win.storageEvent = () => win.dispatchEvent(Object.assign(new Event('storage'), { key }));
  return win;
}

for (const [site, factory, services] of [
  ['public', createServiceConsent, ['matomo', 'sentry', 'tally']],
  ['admin', createAdminConsent, ['sentry']],
]) {
  test(site + ' reads consent at startup, revokes across tabs and rejects malformed records', () => {
    const storage = new Map();
    const first = factory(browser(storage));
    assert(first.needsDecision.value);
    assert(!first.allowed('sentry'));
    assert.equal(storage.size, 0);
    first.save(yes);
    const secondWindow = browser(storage);
    const second = factory(secondWindow);
    assert.deepEqual(Object.keys(JSON.parse(storage.get(key)).choices), services);
    for (const id of Object.keys(yes)) assert.equal(second.allowed(id), services.includes(id));
    first.save({});
    secondWindow.storageEvent();
    assert(!second.allowed('sentry'));
    assert(!second.needsDecision.value);
    for (const value of ['null', '{', '{}', JSON.stringify({ version: 1, savedAt: Date.now(), choices: { sentry: 1 } })]) {
      storage.set(key, value);
      secondWindow.storageEvent();
      assert(second.needsDecision.value);
      assert(!second.allowed('sentry'));
    }
    second.dispose();
    first.dispose();
  });

  test(site + ' expires after six calendar months, including at the end of February', t => {
    t.mock.timers.enable({ apis: ['Date'], now: Date.UTC(2026, 7, 31, 12) });
    const storage = new Map();
    const window = browser(storage);
    const consent = factory(window);
    consent.save(yes);
    assert(window.delay > 0 && window.delay <= 2_147_483_647);
    t.mock.timers.setTime(Date.UTC(2027, 1, 28, 12) - 1);
    assert(consent.allowed('sentry'));
    t.mock.timers.setTime(Date.UTC(2027, 1, 28, 12));
    assert(!consent.allowed('sentry'));
    window.wake();
    assert(consent.needsDecision.value);
    assert.equal(storage.size, 0);
    consent.save({});
    t.mock.timers.setTime(Date.UTC(2028, 0, 1));
    window.document.dispatchEvent(new Event('visibilitychange'));
    assert(consent.needsDecision.value);
    consent.dispose();
  });

  test(site + ' ignores storage in an iframe and never grants optional services', () => {
    const window = browser(new Map(), true);
    Object.defineProperty(window, 'localStorage', { get() { assert.fail('iframe storage read'); } });
    const consent = factory(window);
    consent.save(yes);
    consent.openPreferences('sentry');
    assert(!consent.allowed('sentry'));
    assert(!consent.needsDecision.value);
    assert(!consent.preferencesOpen.value);
    consent.dispose();
  });

  test(site + ' keeps the current choice for this page when storage is unavailable', () => {
    const window = browser();
    Object.defineProperty(window, 'localStorage', { get() { throw new Error('blocked'); } });
    const consent = factory(window);
    consent.save(yes);
    window.dispatchEvent(new Event('focus'));
    assert(consent.allowed('sentry'));
    consent.save({});
    assert(!consent.allowed('sentry'));
    consent.dispose();
  });
}

test('standalone frontend builds carry the same consent controls and decision rules', async () => {
  for (const path of ['components/ServiceConsent.vue', 'composables/useServiceConsent.ts']) {
    const [site, admin] = await Promise.all(['../client/', '../../frontend-admin/client/'].map(prefix =>
      readFile(new URL(prefix + path, import.meta.url), 'utf8')));
    assert.equal(site, admin, path);
  }
});
