import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { ACCOUNT_LOGIN, AccountApiError, THE_GUY_DEVICE_ID } from '../accounts/api.ts';
import type { AccountApi, ViewerAccess } from '../accounts/api.ts';
import { ConnectionSetupError } from '../sources/connection.ts';
import { useAppearance } from './AppearanceProvider.tsx';
import { AppText, Button, commonStyles } from './components.tsx';
import { ConnectionField } from './ConnectionField.tsx';

function accessLabel(viewer: ViewerAccess): string {
  if (viewer.blocked) return viewer.cleanupPending ? 'Blocked · broker disconnect pending' : 'Blocked';
  return 'Restored · broker cleanup pending';
}

export function DeviceViewers({ api, ownerLogin, onFailure }: {
  api: AccountApi;
  ownerLogin: string;
  onFailure: (api: AccountApi, reason: unknown) => void;
}) {
  const { palette } = useAppearance();
  const [viewers, setViewers] = useState<ViewerAccess[] | null>(null);
  const [username, setUsername] = useState('');
  const [notice, setNotice] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const request = useRef<AbortController | null>(null);
  const normalized = username.trim().toLowerCase();
  const isOwner = normalized === ownerLogin;
  const canSubmit = !busy && !isOwner && ACCOUNT_LOGIN.test(normalized);

  const run = useCallback(async (action: (signal: AbortSignal) => Promise<void>) => {
    request.current?.abort();
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setNotice('');
    setError('');
    try {
      await action(controller.signal);
    } catch (reason) {
      if (controller.signal.aborted) return;
      if (reason instanceof AccountApiError && (reason.status === 401 || reason.status === 403)) {
        onFailure(api, reason);
      } else {
        setError(reason instanceof ConnectionSetupError ? reason.message : 'Could not update viewer access.');
      }
    } finally {
      if (!controller.signal.aborted) setBusy(false);
    }
  }, [api, onFailure]);

  const refresh = useCallback(() => run(async signal => {
    const current = await api.viewers(THE_GUY_DEVICE_ID, signal);
    if (!signal.aborted) setViewers(current);
  }), [api, run]);

  useEffect(() => {
    void refresh();
    return () => request.current?.abort();
  }, [refresh]);

  function setBlocked(blocked: boolean) {
    void run(async signal => {
      const viewer = await api.setViewerBlocked(THE_GUY_DEVICE_ID, normalized, blocked, signal);
      if (signal.aborted) return;
      setViewers(previous => {
        const updated = (previous ?? []).filter(item => item.username !== viewer.username);
        if (viewer.blocked || viewer.cleanupPending) updated.push(viewer);
        return updated.sort((left, right) => left.username.localeCompare(right.username));
      });
      if (!viewer.blocked && !viewer.cleanupPending) setNotice('@' + viewer.username + ' can watch again.');
    });
  }

  return (
    <View style={commonStyles.section} testID="device-viewers">
      <ConnectionField
        label="Viewer username"
        value={username}
        onChange={setUsername}
        maximum={80}
        editable={!busy}
      />
      {isOwner && <AppText>The owner keeps access.</AppText>}
      <View style={commonStyles.buttonRow}>
        <Button label="Block viewer" onPress={() => setBlocked(true)} disabled={!canSubmit} />
        <Button label="Restore viewer" secondary onPress={() => setBlocked(false)} disabled={!canSubmit} />
      </View>
      {!!error && <AppText accessibilityRole="alert" style={{ color: palette.colors.error }}>{error}</AppText>}
      <View style={commonStyles.section} accessibilityLiveRegion="polite">
        {!!notice && <AppText>{notice}</AppText>}
        {viewers?.length === 0 && <AppText>No blocked viewers.</AppText>}
        {viewers?.map(viewer => (
          <AppText key={viewer.username} style={commonStyles.body}>
            @{viewer.username} · {accessLabel(viewer)}
          </AppText>
        ))}
      </View>
      <Button label={busy ? 'Updating access…' : 'Refresh viewers'} secondary disabled={busy} onPress={() => void refresh()} />
    </View>
  );
}
