import { wrapHeading } from '../sources/motion.ts';

export function parseHeadingOffset(value: string): number | null {
  const text = value.trim().replace('−', '-').replace(',', '.');
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const degrees = Number(text);
  return Math.abs(degrees) <= 360 ? degrees : null;
}

export function adjustedHeading(heading: number | null, offset: number): number | null {
  return heading === null || offset === 0 ? heading : wrapHeading(heading + offset);
}
