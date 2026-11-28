import { StyleSheet, TextInput, View } from 'react-native';
import { AppText } from './components.tsx';
import { useAppearance } from './AppearanceProvider.tsx';

export function ConnectionField({ label, value, onChange, placeholder, secret = false, maximum = 2048 }: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  placeholder?: string;
  secret?: boolean;
  maximum?: number;
}) {
  const { palette } = useAppearance();
  return (
    <View style={styles.field}>
      <AppText style={[styles.label, { color: palette.colors.secondary }]}>{label}</AppText>
      <TextInput
        accessibilityLabel={label}
        value={value}
        onChangeText={onChange}
        placeholder={placeholder}
        placeholderTextColor={palette.colors.secondary}
        autoCapitalize="none"
        autoCorrect={false}
        secureTextEntry={secret}
        maxLength={maximum}
        style={[styles.input, {
          color: palette.colors.ink, borderColor: palette.colors.border,
          backgroundColor: palette.colors.surface,
        }]}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  field: { gap: 7 },
  label: { fontSize: 12, lineHeight: 18 },
  input: { minHeight: 46, paddingHorizontal: 12, paddingVertical: 10, borderWidth: 1, borderRadius: 9, fontSize: 14 },
});
