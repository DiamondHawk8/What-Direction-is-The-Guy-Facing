import { Image, StyleSheet, View } from 'react-native';

const foil = require('../../../assets/gold-foil.jpg');

export function GoldFoil() {
  return (
    <View style={[StyleSheet.absoluteFill, styles.backdrop]} pointerEvents="none"
      aria-hidden accessibilityElementsHidden testID="gold-foil">
      <Image source={foil} resizeMode="cover" style={styles.texture} accessible={false} />
      <View style={[StyleSheet.absoluteFill, styles.tint]} />
    </View>
  );
}

const styles = StyleSheet.create({
  backdrop: { backgroundColor: '#2C1705' },
  texture: { width: '100%', height: '100%', opacity: 0.85 },
  tint: { backgroundColor: 'rgba(25, 11, 0, 0.58)' },
});
