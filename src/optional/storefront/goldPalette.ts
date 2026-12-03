import type { Palette } from '../../ui/theme.ts';

export const goldPalette: Palette = {
  name: 'Gold',
  dark: false,
  colors: {
    background: '#FFD817',
    surface: '#FFF0A8',
    surfaceMuted: '#FFDC42',
    ink: '#280D1D',
    secondary: '#4B2814',
    border: '#925510',
    accent: '#68116C',
    onAccent: '#FFF8D0',
    warning: '#703B00',
    error: '#8B1231',
    figureShadow: '#090600',
  },
  figure: { shadow: [116, 74, 8], light: [255, 226, 106] },
};
