import { Pressable, StyleSheet, View } from 'react-native';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText } from './components.tsx';
import { Icon } from './Icon.tsx';
import { tabs } from './navigation.ts';

export function AppTabs({ pages, activeTab, onSelect, desktop }: {
  pages: typeof tabs;
  activeTab: number;
  onSelect: (index: number) => void;
  desktop: boolean;
}) {
  const { palette: { colors } } = useAppearance();

  return (
    <View accessibilityRole="tablist" accessibilityLabel="App pages" testID={desktop ? 'desktop-tabs' : 'mobile-tabs'}
      style={desktop ? styles.desktopBar : [styles.mobileBar, { borderTopColor: colors.border }]}>
      {pages.map((tab, index) => {
        const selected = index === activeTab;
        const color = selected ? colors.accent : colors.secondary;
        return (
          <Pressable
            key={tab.id}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={tab.label}
            onPress={() => onSelect(index)}
            style={({ pressed }) => [
              desktop ? styles.desktopTab : styles.mobileTab,
              desktop && selected && { backgroundColor: colors.surfaceMuted },
              pressed && { opacity: 0.65 },
            ]}
          >
            <Icon name={tab.id} color={color} size={desktop ? 19 : 22} />
            <AppText style={[desktop ? styles.desktopLabel : styles.mobileLabel, { color }]}>{tab.label}</AppText>
            {!desktop && selected && <View style={[styles.selectedMark, { backgroundColor: color }]} />}
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  mobileBar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 7 },
  mobileTab: { flex: 1, minHeight: 60, alignItems: 'center', justifyContent: 'center', gap: 4, paddingBottom: 5 },
  mobileLabel: { fontSize: 10, lineHeight: 15, fontWeight: '600' },
  selectedMark: { width: 3, height: 3, borderRadius: 2, position: 'absolute', bottom: 1 },
  desktopBar: { flexDirection: 'row', gap: 6 },
  desktopTab: { flexDirection: 'row', gap: 8, alignItems: 'center', minHeight: 44, paddingHorizontal: 14, borderRadius: 10 },
  desktopLabel: { fontSize: 14, lineHeight: 20, fontWeight: '600' },
});
