import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceTurn, signedAngleDelta, startTurn } from '../src/core/turnChallenge.ts';

function reading(heading, seq, elapsedMs, { session = 'first', generation = 1, ageMs = 0, state = 'LIVE' } = {}) {
  return {
    heading, state, ageMs, connectionGeneration: generation,
    sample: { session_id: session, seq, status: 'ok', measured_at: new Date(elapsedMs).toISOString() },
  };
}

test('north crossing preserves the sign of the turn in either direction', () => {
  assert.equal(signedAngleDelta(350, 20), 30);
  assert.equal(signedAngleDelta(20, 350), -30);
  assert.equal(signedAngleDelta(80, 80), 0);
});

test('a clockwise turn wins after a steady hold on new samples', () => {
  let turn = startTurn(reading(350, 0, 0));
  turn = advanceTurn(turn, reading(20, 1, 200));
  assert.equal(turn.degrees, 30);
  turn = advanceTurn(turn, reading(80, 2, 400));
  assert.equal(turn.phase, 'turning');
  assert.equal(advanceTurn(turn, reading(80, 2, 1_000)), turn);
  turn = advanceTurn(turn, reading(82, 3, 800));
  assert.equal(turn.phase, 'turning');
  assert.equal(advanceTurn(turn, reading(81, 4, 1_100)).phase, 'complete');
});

test('standing still or reaching the bearing the wrong way never wins', () => {
  let turn = startTurn(reading(350, 0, 0));
  turn = advanceTurn(turn, reading(260, 1, 200));
  turn = advanceTurn(turn, reading(170, 2, 400));
  turn = advanceTurn(turn, reading(80, 3, 600));
  turn = advanceTurn(turn, reading(80, 4, 1_400));
  assert.equal(turn.degrees, -270);
  assert.equal(turn.phase, 'turning');
  assert.equal(advanceTurn(startTurn(reading(80, 0, 0)), reading(80, 1, 1_000)).degrees, 0);
});

test('stale and unavailable readings pause and require a fresh baseline', () => {
  const stale = reading(90, 2, 500, { state: 'STALE', ageMs: 3_000 });
  assert.equal(startTurn(stale), null);
  let turn = advanceTurn(startTurn(reading(0, 0, 0)), reading(90, 1, 200));
  turn = advanceTurn(turn, stale);
  assert.equal(turn.phase, 'paused');
  assert.equal(turn.hold, null);
  turn = advanceTurn(turn, reading(90, 3, 3_700));
  assert.equal(turn.degrees, 0);
  assert.equal(advanceTurn(turn, reading(90, 4, 4_400)).phase, 'turning');
});

test('publisher changes and reconnects reset the baseline even if no paused frame was rendered', () => {
  const turning = advanceTurn(startTurn(reading(0, 0, 0)), reading(90, 1, 200));
  for (const sample of [reading(90, 0, 900, { session: 'new' }), reading(90, 2, 900, { generation: 2 })]) {
    const reset = advanceTurn(turning, sample);
    assert.equal(reset.phase, 'turning');
    assert.equal(reset.degrees, 0);
    assert.equal(reset.hold, null);
  }
});
