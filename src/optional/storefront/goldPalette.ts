import type { Palette } from '../../ui/theme.ts';

export const goldPalette: Palette = {
  name: 'Gold',
  dark: true,
  colors: {
    background: '#230F02',
    surface: '#301C07',
    surfaceMuted: '#4A300B',
    ink: '#FFF6DB',
    secondary: '#FFF0CA',
    border: '#D2A94C',
    accent: '#FFE082',
    onAccent: '#311B05',
    warning: '#FFE18D',
    error: '#FFB39C',
    figureShadow: '#090600',
  },
  figure: { shadow: [116, 74, 8], light: [255, 226, 106] },
};
