import { ScrollView, StyleSheet, View } from 'react-native';
import { previewCatalog } from './catalog.ts';
import type { ProductId } from './catalog.ts';
import { useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';

const productMarks = { gold: 'Au', lowercase: 'aa', plus: '+' };

export function ExtrasScreen({ previews, onToggle, onShowOffer }: {
  previews: Record<ProductId, boolean>;
  onToggle: (product: ProductId) => void;
  onShowOffer: () => void;
}) {
  const { palette } = useAppearance();
  const { colors } = palette;
  return (
    <ScrollView contentContainerStyle={commonStyles.page} testID="extras-page">
      <View style={styles.disclosure}>
        <AppText style={[styles.previewTitle, { color: colors.accent }]}>Store preview</AppText>
        <AppText style={[commonStyles.body, { color: colors.secondary }]}>
          Try the concepts. No payments, purchases, or subscriptions are created.
        </AppText>
      </View>

      {previewCatalog.map(product => {
        const enabled = previews[product.id];
        return (
          <View key={product.id} style={[styles.product, { borderColor: colors.border }]}>
            <View style={styles.productHeader}>
              <View style={[styles.mark, { backgroundColor: colors.surfaceMuted }]}>
                <AppText style={[styles.markText, { color: colors.accent }]}>{productMarks[product.id]}</AppText>
              </View>
              <View style={styles.nameColumn}>
                <AppText style={styles.name}>{product.name}</AppText>
                <AppText style={[styles.kind, { color: colors.secondary }]}>{product.kind} concept</AppText>
              </View>
            </View>
            <AppText style={[commonStyles.body, { color: colors.secondary }]}>{product.description}</AppText>
            <Button
              label={enabled ? 'Stop preview' : 'Preview ' + product.name}
              testID={'preview-' + product.id}
              selected={enabled}
              secondary={enabled}
              onPress={() => onToggle(product.id)}
            />
            {enabled && <AppText style={[styles.active, { color: colors.accent }]}>Preview active for this session</AppText>}
          </View>
        );
      })}

      <AppText style={[styles.note, { color: colors.secondary }]}>
        Billing and purchase restoration are not connected. These previews do not grant paid ownership.
      </AppText>
      <Button label="Show sample offer notification" secondary onPress={onShowOffer} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  disclosure: { gap: 8 },
  previewTitle: { fontSize: 14, fontWeight: '600' },
  product: { borderTopWidth: 1, paddingTop: 22, gap: 16 },
  productHeader: { flexDirection: 'row', alignItems: 'center', gap: 14 },
  mark: { width: 52, height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  markText: { fontSize: 27, fontWeight: '500' },
  nameColumn: { flex: 1, gap: 4 },
  name: { fontSize: 20, fontWeight: '600' },
  kind: { fontSize: 11, lineHeight: 17 },
  active: { fontSize: 12, lineHeight: 18 },
  note: { fontSize: 12, lineHeight: 19 },
});
