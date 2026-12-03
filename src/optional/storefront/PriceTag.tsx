import { StyleSheet } from 'react-native';
import { AppText } from '../../ui/components.tsx';

export function PriceTag({ price }: { price: string }) {
  return <AppText style={styles.tag}>{price}</AppText>;
}

const styles = StyleSheet.create({
  tag: {
    position: 'absolute', top: 10, right: 10, backgroundColor: '#FFF9ED', color: '#29221D',
    fontSize: 13, lineHeight: 18, fontWeight: '700', paddingHorizontal: 10, paddingVertical: 4,
    borderWidth: 1, borderColor: '#BAAE99', borderRadius: 5, overflow: 'hidden',
  },
});
