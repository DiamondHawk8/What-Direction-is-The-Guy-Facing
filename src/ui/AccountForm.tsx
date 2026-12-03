import { useState } from 'react';
import { View } from 'react-native';
import { ACCOUNT_LOGIN } from '../accounts/api.ts';
import type { SourceController } from '../useSources.ts';
import { AppText, Button, commonStyles, SectionTitle } from './components.tsx';
import { ConnectionField } from './ConnectionField.tsx';

export function AccountForm({ sources }: { sources: SourceController }) {
  const [creating, setCreating] = useState(false);
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  const busy = sources.pending !== null;
  const validLogin = creating ? ACCOUNT_LOGIN.test(login.trim().toLowerCase()) : Boolean(login.trim());
  const canSubmit = !busy && validLogin && password.length >= (creating ? 12 : 1);

  function submit() {
    if (!canSubmit) return;
    void sources.authenticate(login.trim(), password, creating ? 'register' : 'sign-in');
    setPassword('');
  }

  function changeMode() {
    setCreating(!creating);
    setPassword('');
  }

  if (!sources.accountAvailable) {
    return <AppText style={commonStyles.body}>Account sign-in is unavailable in this build.</AppText>;
  }

  let buttonLabel = creating ? 'Create account' : 'Sign in';
  if (sources.pending === 'register') buttonLabel = 'Creating account…';
  if (sources.pending === 'sign-in') buttonLabel = 'Signing in…';
  if (sources.pending === 'sign-out') buttonLabel = 'Signing out…';

  return (
    <View style={commonStyles.section} testID="account-form">
      <SectionTitle>{creating ? 'Create a free account' : 'Sign in'}</SectionTitle>
      {creating && (
        <AppText style={commonStyles.body}>
          Use 3 to 64 letters, digits, dots, underscores, or hyphens for your login. Use at least 12 characters for your password.
        </AppText>
      )}
      <ConnectionField label="Username" value={login} onChange={setLogin} maximum={80} autoComplete="username" editable={!busy} />
      <ConnectionField
        label="Password"
        value={password}
        onChange={setPassword}
        maximum={128}
        autoComplete={creating ? 'new-password' : 'current-password'}
        secret
        editable={!busy}
        onSubmitEditing={submit}
      />
      <View style={commonStyles.buttonRow}>
        <Button label={buttonLabel} onPress={submit} disabled={!canSubmit} />
        <Button
          label={creating ? 'Back to sign-in' : 'Create free account'}
          onPress={changeMode}
          disabled={busy}
          secondary
        />
      </View>
    </View>
  );
}
