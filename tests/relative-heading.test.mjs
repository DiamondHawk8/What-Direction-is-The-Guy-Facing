import assert from 'node:assert/strict';
import test from 'node:test';
import { parseTelemetry, topics } from '../src/core/contract.ts';
import { ViewerEngine } from '../src/core/viewer.ts';
import { displayedHeading } from '../src/core/relativeHeading.ts';
import { restrictHeadingAge } from '../src/core/headingAge.ts';
import { emptyActivity, recordActivity } from '../src/core/activity.ts';

const epoch = Date.parse('2026-12-03T07:00:00.000Z');
const session = '11111111-1111-4111-8111-111111111111';
const device = 'demo-001';
const topic = topics(device);
const clock = (ms = 0) => ({ wallMs: epoch + ms, monoMs: ms });
function packet(heading, seq, ms = seq * 200, reference = 350, id = 'stream:1', state = 'ready') {
  return {
    schema_version: 1, device_id: device, session_id: session, seq,
    measured_at: new Date(epoch + ms).toISOString(), heading_deg: heading,
    heading_reference: 'magnetic', source: 'usb_gateway', status: heading === null ? 'sensor_error' : 'ok',
    relative: {
      heading_deg: heading === null || reference === null ? null : (heading - reference + 360) % 360,
      reference_deg: reference, reference_id: reference === null ? null : id, zero_state: state,
    },
  };
}
function engine() {
  const e = new ViewerEngine(device);
  e.ingest({ type: 'connection', state: 'connected' }, clock());
  return e;
}
function receive(e, sample, ms = sample.seq * 200, retained = false) {
  e.ingest({ type: 'packet', topic: topic.telemetry, payload: JSON.stringify(sample), retained }, clock(ms));
  return e.snapshot(clock(ms));
}

test('magnetic 350 -> 20 -> 350 produces shared relative 0 -> 30 -> 0', () => {
  const a = engine(), b = engine();
  [350, 20, 350].forEach((magnetic, seq) => {
    const av = receive(a, packet(magnetic, seq)), bv = receive(b, packet(magnetic, seq));
    assert.equal(av.heading, magnetic);
    assert.equal(av.sample.heading_reference, 'magnetic');
    assert.equal(displayedHeading(av, 'relative'), [0, 30, 0][seq]);
    assert.equal(displayedHeading(av, 'relative'), displayedHeading(bv, 'relative'));
    assert.equal(av.sample.relative.reference_id, bv.sample.relative.reference_id);
  });
});

test('malformed extension is removed without losing valid magnetic telemetry', () => {
  const e = engine(); receive(e, packet(20, 0));
  const invalid = [null, {}, [], { ...packet(20, 0).relative, heading_deg: 360 },
    { ...packet(20, 0).relative, heading_deg: 0 },
    { ...packet(20, 0).relative, reference_deg: null },
    { ...packet(20, 0).relative, reference_id: null },
    { ...packet(20, 0).relative, reference_id: 'x'.repeat(161) },
    { ...packet(20, 0).relative, zero_state: 'unknown' }];
  invalid.forEach((relative, i) => {
    const v = receive(e, { ...packet(20, i + 1), relative });
    assert.equal(v.state, 'LIVE'); assert.equal(v.heading, 20);
    assert.equal(v.sample.relative, undefined);
    assert.equal(displayedHeading(v, 'relative'), null);
  });
});

test('old firmware and unreferenced packets never invent zero or reuse a reference', () => {
  const e = engine(); receive(e, packet(350, 0));
  const legacy = packet(350, 1); delete legacy.relative;
  let v = receive(e, legacy);
  assert.equal(displayedHeading(v, 'magnetic'), 350);
  assert.equal(displayedHeading(v, 'relative'), null);
  for (const state of ['unreferenced', 'pending', 'retry']) {
    v = receive(e, packet(350, v.sample.seq + 1, undefined, null, null, state));
    assert.equal(v.state, 'LIVE'); assert.equal(v.sample.relative.reference_id, null);
    assert.equal(displayedHeading(v, 'relative'), null);
  }
});

test('fault, disconnect, retained packets and heartbeats cannot keep relative data live', () => {
  const e = engine(); let v = receive(e, packet(350, 0));
  assert.equal(displayedHeading(v, 'relative'), 0);
  v = receive(e, packet(null, 1));
  assert.equal(v.state, 'SENSOR ERROR'); assert.equal(displayedHeading(v, 'relative'), null);
  receive(e, packet(20, 2));
  e.ingest({ type: 'packet', topic: topic.status, retained: false, payload: JSON.stringify({
    schema_version: 1, device_id: device, session_id: session, state: 'online',
    reason: 'connected', timestamp: new Date(epoch + 3400).toISOString(),
  }) }, clock(3400));
  assert.equal(e.snapshot(clock(3400)).state, 'STALE');
  assert.equal(displayedHeading(e.snapshot(clock(3400)), 'relative'), null);
  e.ingest({ type: 'connection', state: 'disconnected' }, clock(3500));
  assert.equal(displayedHeading(e.snapshot(clock(3500)), 'relative'), null);
  e.ingest({ type: 'connection', state: 'connected' }, clock(3600));
  v = receive(e, packet(20, 3, 3600), 3600, true);
  assert.equal(v.state, 'WAITING'); assert.equal(displayedHeading(v, 'relative'), null);
  v = receive(e, packet(20, 3, 3700), 3700);
  assert.equal(displayedHeading(v, 'relative'), 30);
});

test('stricter display-age setting clears relative data without changing the contract', () => {
  const e = engine(); receive(e, packet(20, 0));
  const v = e.snapshot(clock(1200));
  assert.equal(v.state, 'LIVE');
  assert.equal(displayedHeading(restrictHeadingAge(v, 1000), 'relative'), null);
  assert.equal(displayedHeading(v, 'relative'), 30);
});

test('duplicate, stale, future and retired-session samples cannot change the reference', () => {
  const e = engine(); receive(e, packet(20, 1));
  receive(e, packet(20, 1, 200, 20, 'wrong:1'), 200);
  receive(e, packet(20, 2, -4000, 20, 'wrong:2'), 300);
  receive(e, packet(20, 2, 10000, 20, 'wrong:3'), 400);
  assert.equal(e.snapshot(clock(400)).sample.relative.reference_id, 'stream:1');
  const next = { ...packet(20, 0, 500, 20, 'new:1'), session_id: '22222222-2222-4222-8222-222222222222' };
  receive(e, next, 500); receive(e, packet(20, 3, 600), 600);
  assert.equal(e.snapshot(clock(600)).sample.relative.reference_id, 'new:1');
});

test('a new zero takes effect even when the viewer missed the pending packet', () => {
  const e = engine();
  const before = receive(e, packet(20, 0));
  const reset = receive(e, packet(20, 1, 200, 20, 'stream:2'));
  assert.equal(displayedHeading(before, 'relative'), 30);
  assert.equal(displayedHeading(reset, 'relative'), 0);
  assert.equal(displayedHeading(reset, 'magnetic'), 20);
  assert.equal(reset.sample.relative.reference_id, 'stream:2');
  const next = receive(e, packet(50, 2, 400, 20, 'stream:2'));
  assert.equal(displayedHeading(next, 'relative'), 30);
});

test('pending and retry readings use the previous zero until the board accepts a new one', () => {
  const e = engine();
  receive(e, packet(350, 0));
  for (const [i, state] of ['pending', 'retry'].entries()) {
    const v = receive(e, packet(20, i + 1, undefined, 350, 'stream:1', state));
    assert.equal(v.sample.relative.zero_state, state);
    assert.equal(v.sample.relative.reference_id, 'stream:1');
    assert.equal(displayedHeading(v, 'magnetic'), 20);
    assert.equal(displayedHeading(v, 'relative'), 30);
  }
  const ready = receive(e, packet(20, 3, 600, 20, 'stream:2'));
  assert.equal(displayedHeading(ready, 'relative'), 0);
});

test('activity records magnetic headings even while a relative view is selected', () => {
  const sample = parseTelemetry(JSON.stringify(packet(20, 0)), device);
  const activity = recordActivity(emptyActivity(), sample);
  assert.equal(activity.recent[0].heading, 20);
});
