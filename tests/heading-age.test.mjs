import assert from 'node:assert/strict';
import test from 'node:test';
import { beginActivitySession, observeActivity } from '../src/core/activity.ts';
import { parseHeadingAge, restrictHeadingAge } from '../src/core/headingAge.ts';
import { startTurn } from '../src/core/turnChallenge.ts';

test('custom freshness accepts decimals within the existing limit', () => {
  assert.equal(parseHeadingAge('.5'), 500);
  assert.equal(parseHeadingAge(' 1,25 '), 1_250);
  assert.equal(parseHeadingAge('3'), 3_000);
  for (const invalid of ['0', '0.0999', '3.0001', '30', '-1', 'Infinity', '1e0', '']) {
    assert.equal(parseHeadingAge(invalid), null);
  }
});

test('an expired preview heading is unavailable to the viewer, activity and challenge', () => {
  const live = {
    state: 'LIVE', heading: 120, ageMs: 499, connectionGeneration: 1,
    sample: { heading_deg: 120, status: 'ok', session_id: 'first', seq: 0,
      source: 'simulator', measured_at: '2026-12-02T12:00:00.000Z' },
  };
  assert.equal(restrictHeadingAge(live, 500), live);
  const expired = restrictHeadingAge({ ...live, ageMs: 500 }, 500);
  assert.equal(expired.state, 'STALE');
  assert.equal(expired.heading, null);
  assert.equal(startTurn(expired), null);
  const statistics = beginActivitySession(1, 'simulation');
  assert.equal(observeActivity(statistics, expired), statistics);
  assert.equal(restrictHeadingAge(expired, 3_000), expired);
});
