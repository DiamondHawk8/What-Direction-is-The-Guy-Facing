import { memo, useId } from 'react';
import { StyleSheet, View } from 'react-native';
import Svg, { ClipPath, Defs, Ellipse, FeColorMatrix, Filter, G, Image as SvgImage, Path, Polygon, RadialGradient, Rect, Stop } from 'react-native-svg';
import guyModel from '../../../assets/guy-model.json';
import { GuyHologram } from '../../ui/hologram/GuyHologram.tsx';
import { hologramSize, projectHologram } from '../../ui/hologram/projection.ts';

const standeeImage = require('../../../assets/guy-standee.png');
const { width, height } = hologramSize;
const scanLines = Array.from({ length: Math.ceil(height / 4) }, (_, row) => `M0 ${row * 4} H${width}`).join(' ');

export const RetroGuy = memo(function RetroGuy({ heading }: { heading: number | null }) {
  const id = useId().replace(/[^a-zA-Z0-9_-]/g, '');
  const glow = `retro-glow-${id}`;
  const cutout = `retro-cutout-${id}`;
  const faces = heading === null ? [] : projectHologram(guyModel, heading);

  if (heading === null) return <GuyHologram heading={null} />;

  return (
    <Svg width="100%" height="100%" viewBox={`0 0 ${width} ${height}`} testID="retro-guy">
      <Defs>
        <RadialGradient id={glow} cx="50%" cy="68%" rx="60%" ry="62%">
          <Stop offset="0" stopColor="#1B5555" />
          <Stop offset="1" stopColor="#06171B" />
        </RadialGradient>
        <ClipPath id={cutout}>
          <Path d={faces.map(face => `M ${face.points} Z`).join(' ')} />
        </ClipPath>
      </Defs>
      <Rect width={width} height={height} rx={10} fill={`url(#${glow})`} />
      <Ellipse cx={190} cy={277} rx={108} ry={27} fill="#6AF4D9" opacity={0.15} />
      <Ellipse cx={190} cy={277} rx={84} ry={20} fill="none" stroke="#73F5E0" opacity={0.6} />
      <Path d="M 114 278 L 152 42 H 229 L 266 278 Z" fill="#62EBDA" opacity={0.09} />
      <G>
        {faces.map(face => {
          const color = `hsl(171, 53%, ${20 + Math.round(face.brightness * 60)}%)`;
          return <Polygon key={face.index} points={face.points} fill={color} stroke={color} strokeWidth={0.28} />;
        })}
      </G>
      <Path d={scanLines} clipPath={`url(#${cutout})`} stroke="#C1FFF1" strokeWidth={0.7} opacity={0.45} />
      <Path d={scanLines} stroke="#C1FFF1" strokeWidth={0.5} opacity={0.12} />
    </Svg>
  );
});

// These prints recolor luminance, preserving the cutout's alpha and solid black redaction.
const prints = {
  ivory: '1 .9 .4 0 0  .95 .86 .38 0 0  .83 .75 .33 0 0  0 0 0 1 0',
  cerulean: '.06 .05 .03 0 0  .36 .55 .28 0 0  .96 1 .9 0 0  0 0 0 1 0',
  garnet: '1 .65 .4 0 0  .08 .03 .03 0 0  .19 .12 .09 0 0  0 0 0 1 0',
  malachite: '.06 .08 .03 0 0  .68 .93 .44 0 0  .30 .42 .24 0 0  0 0 0 1 0',
  orchid: '.85 .72 .44 0 0  .16 .12 .1 0 0  1 .8 .7 0 0  0 0 0 1 0',
};

export function StandeeGuy({ heading, print }: { heading: number | null; print?: keyof typeof prints }) {
  const filterId = 'print-' + useId().replace(/[^a-zA-Z0-9_-]/g, '');
  if (heading === null) return <GuyHologram heading={null} />;

  // South faces the camera, like the default Guy. The same flat image shows on the reverse.
  const rotation = `${180 - heading}deg`;
  return (
    <View style={styles.standeeStage} testID="photo-standee">
      <View style={[styles.standee, { transform: [{ perspective: 700 }, { rotateY: rotation }] }]}>
        <Svg width="100%" height="100%" viewBox="0 0 200 300">
          {print && <Defs><Filter id={filterId}>
            <FeColorMatrix type="matrix" values={prints[print]} />
          </Filter></Defs>}
          <SvgImage href={standeeImage} width={200} height={300} preserveAspectRatio="xMidYMid meet"
            filter={print ? `url(#${filterId})` : undefined} />
        </Svg>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  standeeStage: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  standee: { width: '95%', height: '94%', backfaceVisibility: 'visible' },
});
