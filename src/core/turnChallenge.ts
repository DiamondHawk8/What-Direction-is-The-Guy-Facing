import { STALE_MS } from './contract.ts';
import type { Snapshot } from './viewer.ts';

export const TURN_TARGET = 90;
const TARGET_TOLERANCE = 8;
const HOLD_TOLERANCE = 5;
const HOLD_MS = 700;
const MAX_HOLD_GAP_MS = 1_250;

type TurnSample = {
  sessionId: string;
  connectionGeneration: number;
  sequence: number;
  heading: number;
  measuredAtMs: number;
};

export type Turn = {
  phase: 'turning' | 'paused' | 'complete';
  last: TurnSample;
  degrees: number;
  hold: { degrees: number; sinceMs: number } | null;
};

// Magnetic bearings increase clockwise. Crossing north should add only the small turn.
export function signedAngleDelta(from: number, to: number): number {
  return (to - from + 540) % 360 - 180;
}

function freshSample(view: Snapshot | null): TurnSample | null {
  const sample = view?.sample;
  if (view?.state !== 'LIVE' || sample?.status !== 'ok' || view.heading === null ||
      view.ageMs === null || view.ageMs >= STALE_MS) return null;

  return {
    sessionId: sample.session_id,
    connectionGeneration: view.connectionGeneration,
    sequence: sample.seq,
    heading: view.heading,
    measuredAtMs: Date.parse(sample.measured_at),
  };
}

function baseline(sample: TurnSample): Turn {
  return { phase: 'turning', last: sample, degrees: 0, hold: null };
}

export function startTurn(view: Snapshot | null): Turn | null {
  const sample = freshSample(view);
  return sample && baseline(sample);
}

export function advanceTurn(turn: Turn, view: Snapshot | null): Turn {
  if (turn.phase === 'complete') return turn;
  const sample = freshSample(view);
  if (!sample) return turn.phase === 'paused' ? turn : { ...turn, phase: 'paused', hold: null };

  const previous = turn.last;
  if (sample.connectionGeneration !== previous.connectionGeneration || sample.sessionId !== previous.sessionId) {
    return baseline(sample);
  }
  if (sample.sequence <= previous.sequence) return turn;

  const gap = sample.measuredAtMs - previous.measuredAtMs;
  if (turn.phase === 'paused' || gap >= STALE_MS || gap < 0) return baseline(sample);

  const degrees = turn.degrees + signedAngleDelta(previous.heading, sample.heading);
  if (Math.abs(degrees - TURN_TARGET) > TARGET_TOLERANCE) {
    return { phase: 'turning', last: sample, degrees, hold: null };
  }

  // Require new readings near the same bearing throughout the hold.
  let hold = turn.hold;
  if (!hold || gap > MAX_HOLD_GAP_MS || Math.abs(degrees - hold.degrees) > HOLD_TOLERANCE) {
    hold = { degrees, sinceMs: sample.measuredAtMs };
  }
  const phase = sample.measuredAtMs - hold.sinceMs >= HOLD_MS ? 'complete' : 'turning';
  return { phase, last: sample, degrees, hold };
}
