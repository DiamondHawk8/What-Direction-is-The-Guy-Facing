import type { Palette } from '../../ui/theme.ts';

export const goldPalette: Palette = {
  name: 'Gold',
  dark: true,
  colors: {
    background: '#241B05',
    surface: '#392B09',
    surfaceMuted: '#544013',
    ink: '#FFF0B0',
    secondary: '#D3BD78',
    border: '#7F6520',
    accent: '#FFD44D',
    onAccent: '#302100',
    warning: '#FFE18D',
    error: '#FFB39C',
    figureShadow: '#090600',
  },
  figure: { shadow: [116, 74, 8], light: [255, 226, 106] },
};
