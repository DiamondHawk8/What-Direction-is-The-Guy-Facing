import type { Snapshot } from './viewer.ts';

export type HeadingMode = 'magnetic' | 'relative';
export type ZeroState = 'unreferenced' | 'pending' | 'ready' | 'retry';
export type RelativeReading = {
  heading_deg: number | null;
  reference_deg: number | null;
  reference_id: string | null;
  zero_state: ZeroState;
};

const angle = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value >= 0 && value < 360;

/** Validate the optional extension independently of the existing magnetic sample.
 * The physical board owns the zero. Never fill missing fields from older packets.
 */
export function parseRelative(sample: {
  heading_deg: number | null; status: string; relative?: unknown;
}): RelativeReading | null {
  const value = sample.relative;
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const r = value as Record<string, unknown>;
  if (typeof r.zero_state !== 'string' ||
      !['unreferenced', 'pending', 'ready', 'retry'].includes(r.zero_state)) return null;
  if (!(r.heading_deg === null || angle(r.heading_deg)) ||
      !(r.reference_deg === null || angle(r.reference_deg))) return null;
  const hasReference = r.reference_deg !== null;
  if (hasReference) {
    if (typeof r.reference_id !== 'string' || !r.reference_id.length ||
        r.reference_id.length > 160 || r.zero_state === 'unreferenced') return null;
  } else if (r.reference_id !== null || r.heading_deg !== null || r.zero_state === 'ready') return null;
  const usable = sample.status === 'ok' && angle(sample.heading_deg);
  if (!usable) {
    if (r.heading_deg !== null) return null;
  } else if (hasReference) {
    if (!angle(r.heading_deg)) return null;
    const expected = ((sample.heading_deg! - (r.reference_deg as number)) % 360 + 360) % 360;
    if (Math.abs(((r.heading_deg - expected + 540) % 360) - 180) > 0.05) return null;
  }
  return {
    heading_deg: r.heading_deg as number | null,
    reference_deg: r.reference_deg as number | null,
    reference_id: r.reference_id as string | null,
    zero_state: r.zero_state as ZeroState,
  };
}

/** Snapshot state includes the existing age, disconnect and foreground policy. */
export function liveRelative(view: Snapshot | null): RelativeReading | null {
  return view?.state === 'LIVE' && view.heading !== null && view.sample?.status === 'ok'
    ? view.sample.relative ?? null : null;
}

export function displayedHeading(view: Snapshot | null, mode: HeadingMode): number | null {
  if (view?.state !== 'LIVE') return null;
  return mode === 'relative' ? liveRelative(view)?.heading_deg ?? null : view.heading;
}
