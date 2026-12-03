import type { ViewerState } from '../core/viewer.ts';
import { describeSource } from '../core/source.ts';
import type { SourceDescription } from '../core/source.ts';

const directions = [
  'North', 'Northeast', 'East', 'Southeast',
  'South', 'Southwest', 'West', 'Northwest',
];

export type StatusTone = 'positive' | 'neutral' | 'warning' | 'error';

type ReadingStatus = { label: string; tone: StatusTone };

const readingStatuses: Record<Exclude<ViewerState, 'LIVE'>, ReadingStatus> = {
  STALE: { label: 'Heading expired', tone: 'warning' },
  WAITING: { label: 'Waiting for a fresh heading', tone: 'neutral' },
  'SENSOR ERROR': { label: 'Sensor error · heading unavailable', tone: 'error' },
  UNCALIBRATED: { label: 'Sensor needs calibration', tone: 'warning' },
  OFFLINE: { label: 'Tracker offline', tone: 'neutral' },
  DISCONNECTED: { label: 'Connection lost', tone: 'neutral' },
  CONNECTING: { label: 'Connecting…', tone: 'neutral' },
  SUSPENDED: { label: 'Viewer paused', tone: 'neutral' },
  ERROR: { label: 'Connection error', tone: 'error' },
};

export function readingStatus(state: ViewerState, source: SourceDescription = describeSource('simulation')): ReadingStatus {
  if (state === 'LIVE') {
    return {
      label: source.simulated ? 'Live simulation' : 'Live',
      tone: 'positive',
    };
  }
  return readingStatuses[state];
}

export function directionName(heading: number | null): string {
  if (heading === null) return 'Direction unknown';
  return directions[Math.round(heading / 45) % directions.length];
}

export function formatHeading(heading: number | null): string {
  if (heading === null) return '—';
  return String(Math.round(heading) % 360);
}

export function formatAge(ageMs: number | null): string {
  return ageMs === null ? 'None yet' : `${(ageMs / 1000).toFixed(1)} s ago`;
}
