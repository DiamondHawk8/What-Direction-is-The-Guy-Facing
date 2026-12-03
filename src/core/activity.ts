import type { Telemetry } from './contract.ts';
import type { Snapshot } from './viewer.ts';
import type { FeedKind } from '../sources/types.ts';
import { adjustedHeading } from './headingOffset.ts';

export const DIRECTION_LABELS = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
export const HISTORY_LIMIT = 60;

export type HeadingFrame = { heading: number; measuredAtMs: number; source: Telemetry['source'] };

export type Activity = {
  samples: number;
  bins: number[];
  recent: HeadingFrame[];
  lastSession: string | null;
  lastSequence: number;
  sources: Record<Telemetry['source'], number>;
};

export type ActivitySession = {
  scope: number;
  collecting: boolean;
  activity: Activity;
};

export function emptyActivity(): Activity {
  return {
    samples: 0, bins: Array(8).fill(0), recent: [], lastSession: null, lastSequence: -1,
    sources: { simulator: 0, usb_gateway: 0, ble_gateway: 0 },
  };
}

export function beginActivitySession(scope: number, kind: FeedKind | null): ActivitySession {
  return { scope, collecting: kind === 'simulation', activity: emptyActivity() };
}

export function setActivityCollection(session: ActivitySession, collecting: boolean): ActivitySession {
  if (session.collecting === collecting) return session;
  return { ...session, collecting, activity: emptyActivity() };
}

export function observeActivity(session: ActivitySession, view: Pick<Snapshot, 'state' | 'sample'>, offset = 0): ActivitySession {
  if (!session.collecting || view.state !== 'LIVE' || !view.sample) return session;
  const activity = recordActivity(session.activity, view.sample, offset);
  return activity === session.activity ? session : { ...session, activity };
}

// The caller supplies only accepted LIVE samples from ViewerEngine. Re-renders
// must not count a packet twice. Percentages are sample shares, not time shares.
export function recordActivity(activity: Activity, sample: Telemetry, offset = 0): Activity {
  const heading = adjustedHeading(sample.heading_deg, offset);
  if (sample.status !== 'ok' || heading === null) return activity;
  if (sample.session_id === activity.lastSession && sample.seq <= activity.lastSequence) return activity;
  const bins = [...activity.bins];
  bins[Math.round(heading / 45) % 8]++;
  return {
    samples: activity.samples + 1,
    bins,
    recent: [...activity.recent, {
      heading, measuredAtMs: Date.parse(sample.measured_at), source: sample.source,
    }].slice(-HISTORY_LIMIT),
    lastSession: sample.session_id,
    lastSequence: sample.seq,
    sources: { ...activity.sources, [sample.source]: activity.sources[sample.source] + 1 },
  };
}

export function replayDelay(current: HeadingFrame, next: HeadingFrame): number {
  // Preserve the cadence of the turn and skip long periods between connections.
  return Math.max(80, Math.min(1_200, next.measuredAtMs - current.measuredAtMs));
}

export function favoriteDirection(activity: Activity): string {
  if (activity.samples === 0) return '—';
  const maximum = Math.max(...activity.bins);
  const winners = activity.bins.flatMap((count, index) => count === maximum ? [DIRECTION_LABELS[index]] : []);
  return winners.length === 1 ? winners[0] : 'Tie';
}
