import test from 'node:test';
import assert from 'node:assert/strict';
import { sydneyTime, toInstant } from '../public/operations/social/time.js';

test('Sydney plans round-trip across summer, winter and UTC month boundaries', () => {
  for (const [local, utc] of [
    ['2027-01-01T08:00', '2026-12-31T21:00:00.000Z'],
    ['2027-07-01T08:00', '2027-06-30T22:00:00.000Z']
  ]) {
    assert.equal(toInstant(local), utc);
    assert.equal(sydneyTime(utc), local);
  }
});

test('Sydney rejects skipped and repeated daylight-saving times and invalid dates', () => {
  assert.throws(() => toInstant('2027-04-04T02:30'), /skipped or repeated/);
  assert.throws(() => toInstant('2027-10-03T02:30'), /skipped or repeated/);
  assert.throws(() => toInstant('2027-02-30T08:00'), /valid Sydney date/);
});
