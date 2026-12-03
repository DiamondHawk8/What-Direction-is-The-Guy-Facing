import { useState } from 'react';
import { Platform, Settings } from 'react-native';
import { parseHeadingOffset } from './core/headingOffset.ts';

const key = 'wditgf.headingOffset';

function readOffset(): number {
  try {
    const saved = Platform.OS === 'web' ? window.localStorage.getItem(key)
      : Platform.OS === 'ios' ? Settings.get(key) : null;
    return parseHeadingOffset(String(saved)) ?? 0;
  } catch {
    return 0;
  }
}

export function useHeadingOffset() {
  const [offset, setOffset] = useState(readOffset);
  function applyOffset(degrees: number) {
    setOffset(degrees);
    try {
      if (Platform.OS === 'web') window.localStorage.setItem(key, String(degrees));
      else if (Platform.OS === 'ios') Settings.set({ [key]: degrees });
    } catch {
      // The current session still works when storage is unavailable.
    }
  }
  return { offset, applyOffset };
}
