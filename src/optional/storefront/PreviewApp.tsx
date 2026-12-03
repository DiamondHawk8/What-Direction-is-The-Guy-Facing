import { useReducer } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';
import App from '../../../App.tsx';
import type { PreferenceAction } from '../../core/preferences.ts';
import { AppShell } from '../../ui/AppShell.tsx';
import { AppearanceOverride, useAppearance } from '../../ui/AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from '../../ui/components.tsx';
import { goldPalette } from './goldPalette.ts';
import { GoldFoil } from './GoldFoil.tsx';
import { figureForSkin, SkinShop } from './SkinShop.tsx';
import { PlusBriefing } from './PlusBriefing.tsx';
import { FreshnessControl } from './FreshnessControl.tsx';
import { initialStorefrontState, storefrontReducer } from './state.ts';
import { FeaturedExtras } from './FeaturedExtras.tsx';
import { useDesktopLayout } from '../../ui/useDesktopLayout.ts';

function StorefrontShell() {
  const appearance = useAppearance();
  const [storefront, dispatch] = useReducer(storefrontReducer, initialStorefrontState);
  const desktop = useDesktopLayout();
  const palette = storefront.previews.gold ? goldPalette : appearance.palette;
  const plus = storefront.previews.plus;

  function changeAppearance(action: PreferenceAction) {
    appearance.dispatch(action);
    if (action.type === 'theme') dispatch({ type: 'change-theme' });
    if (action.type === 'reset') dispatch({ type: 'reset-appearance' });
  }

  return (
    <AppearanceOverride
      palette={palette}
      formatText={text => storefront.previews.lowercase ? text.toLowerCase() : text}
      dispatch={changeAppearance}
      Figure={figureForSkin(storefront.skin)}
    >
      <AppShell
        shop={
          <ScrollView testID="shop-page" contentContainerStyle={[commonStyles.page, desktop && commonStyles.desktopPage, styles.shop]}>
            <FeaturedExtras previews={storefront.previews} onToggle={product => dispatch({ type: 'toggle', product })} />
            <SkinShop equipped={storefront.skin} onEquip={skin => dispatch({ type: 'equip-skin', skin })} />
          </ScrollView>
        }
        renderViewerExtras={plus ? (view, source, heading) => <PlusBriefing view={view} source={source.label} heading={heading} /> : undefined}
        backgroundArt={storefront.previews.gold ? <GoldFoil /> : undefined}
        maxHeadingAgeMs={plus ? storefront.maxHeadingAgeMs : undefined}
        settingsExtras={plus && <FreshnessControl limit={storefront.maxHeadingAgeMs}
          onLimit={limit => dispatch({ type: 'set-heading-age', limit })} />}
        renderActivityDetails={(details, openShop) => plus ? (
          <View style={commonStyles.section}>
            <AppText style={{ color: palette.colors.accent, fontSize: 11 }}>PLUS PREVIEW</AppText>
            {details}
          </View>
        ) : (
          <View style={[styles.plusPanel, { backgroundColor: palette.colors.surface }]}>
            <AppText style={styles.plusTitle}>Guy Plus</AppText>
            <AppText style={[commonStyles.body, { color: palette.colors.secondary }]}>
              Direction breakdown and recent heading history.
            </AppText>
            <Button label="View Guy Plus in Shop" onPress={openShop} secondary />
          </View>
        )}
      />
    </AppearanceOverride>
  );
}

// The only integration point is index.ts. App.tsx remains a standalone base app.
export default function PreviewApp() {
  return <App Shell={StorefrontShell} />;
}

const styles = StyleSheet.create({
  shop: { gap: 36 },
  plusPanel: { padding: 20, borderRadius: 14, gap: 14 },
  plusTitle: { fontSize: 22, fontWeight: '600' },
});
