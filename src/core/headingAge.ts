import { STALE_MS } from './contract.ts';
import type { Snapshot } from './viewer.ts';

export const MIN_HEADING_AGE_MS = 100;

export function validHeadingAgeMs(limit: number): boolean {
  return Number.isInteger(limit) && limit >= MIN_HEADING_AGE_MS && limit <= STALE_MS;
}

export function parseHeadingAge(text: string): number | null {
  const input = text.trim().replace(',', '.');
  if (!/^\d*\.?\d+$/.test(input)) return null;
  const milliseconds = Number(input) * 1_000;
  if (milliseconds < MIN_HEADING_AGE_MS || milliseconds > STALE_MS) return null;
  const rounded = Math.round(milliseconds);
  return validHeadingAgeMs(rounded) ? rounded : null;
}

export function restrictHeadingAge(view: Snapshot | null, limit: number): Snapshot | null {
  if (!view || view.state !== 'LIVE' || view.ageMs === null ||
      !validHeadingAgeMs(limit) || view.ageMs < limit) return view;

  // The transport and engine still enforce the heading/v1 contract. This option only tightens it.
  return { ...view, state: 'STALE', heading: null };
}
