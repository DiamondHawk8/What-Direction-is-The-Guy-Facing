import { Image, StyleSheet, View } from 'react-native';

export const goldPhoto = require('../../../assets/gold-snuffbox.jpg');

export function GoldFoil() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.backdrop]} pointerEvents="none"
      aria-hidden accessibilityElementsHidden testID="gold-foil">
      <Image source={goldPhoto} resizeMode="stretch" style={styles.texture} accessible={false} />
      <View style={styles.inset} />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#FFD817', paddingVertical: 8 },
  texture: { position: 'absolute', left: 0, top: 0, width: '100%', height: '100%', opacity: 0.85 },
  inset: {
    flex: 1, width: '97%', maxWidth: 1320,
    alignSelf: 'center', borderRadius: 12, backgroundColor: 'rgba(255, 244, 183, 0.5)',
    borderWidth: 3, borderColor: '#BD7600',
  },
});
