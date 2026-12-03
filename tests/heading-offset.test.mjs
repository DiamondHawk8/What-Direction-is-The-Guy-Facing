import assert from 'node:assert/strict';
import test from 'node:test';
import { adjustedHeading, parseHeadingOffset } from '../src/core/headingOffset.ts';
import { emptyActivity, recordActivity } from '../src/core/activity.ts';

test('signed offsets wrap across north and never create a missing reading', () => {
  assert.equal(adjustedHeading(350, parseHeadingOffset('+20')), 10);
  assert.equal(adjustedHeading(5, parseHeadingOffset('−15')), 350);
  assert.equal(adjustedHeading(99.5, parseHeadingOffset('-14,5')), 85);
  assert.equal(adjustedHeading(null, 20), null);
  for (const invalid of ['', '-', '12x', 'Infinity', '361']) assert.equal(parseHeadingOffset(invalid), null);
});

test('activity captures the adjusted bearing once without modifying the tracker reading', () => {
  const sample = { session_id: 'board', seq: 1, source: 'usb_gateway', status: 'ok',
    measured_at: '2026-12-03T08:00:00.000Z', heading_deg: 355 };
  const saved = recordActivity(emptyActivity(), sample, 95);
  assert.equal(saved.recent[0].heading, 90);
  assert.equal(saved.bins[2], 1);
  assert.equal(sample.heading_deg, 355);
  assert.equal(recordActivity(saved, sample, 0), saved);
});
