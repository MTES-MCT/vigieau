import assert from 'node:assert/strict';
import test from 'node:test';
import { isTallySubmission, openAccessibleTallyPopup, TALLY_FORM_URL, TALLY_OPEN_EVENT } from '../client/utils/tally-popup.ts';

test('signals feedback intent locally without constructing a URL from the visited page', () => {
  const target = new EventTarget();
  target.self = target.top = target;
  target.location = new URL('https://vigieau.example/situation?adresse=Secret#private');
  let requested = 0;
  target.addEventListener(TALLY_OPEN_EVENT, () => { requested++; });
  assert.equal(openAccessibleTallyPopup(target), true);
  assert.equal(requested, 1);
  assert.equal(TALLY_FORM_URL, 'https://tally.so/embed/w881YY');
  target.top = {};
  assert.equal(openAccessibleTallyPopup(target), false);
  assert.equal(requested, 1);
});

test('only the displayed form can announce its own submission', () => {
  const frame = {};
  const event = { origin: 'https://tally.so', source: frame, data: '{"event":"Tally.FormSubmitted"}' };
  assert.equal(isTallySubmission(event, frame), true);
  assert.equal(isTallySubmission({ ...event, origin: 'https://another.example' }, frame), false);
  assert.equal(isTallySubmission({ ...event, source: {} }, frame), false);
  assert.equal(isTallySubmission({ ...event, data: 'invalid' }, frame), false);
});
