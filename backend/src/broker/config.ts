import { readFile } from 'node:fs/promises';
import type { BrokerConfig } from './dynsec.js';

function endpoint(value: string | undefined, protocol: string, name: string): string {
  try {
    const url = new URL(value ?? '');
    if (url.protocol !== protocol || !url.hostname || url.username || url.password || url.search || url.hash) {
      throw new Error();
    }
    if (protocol === 'mqtts:' && url.pathname !== '' && url.pathname !== '/') throw new Error();
    return url.href;
  } catch {
    throw new Error('Set a valid ' + name + ' without credentials or query parameters.');
  }
}

export async function loadManagedMqttConfig(env: NodeJS.ProcessEnv = process.env) {
  const {
    MQTT_MANAGEMENT_URL, MQTT_MANAGEMENT_USERNAME, MQTT_MANAGEMENT_PASSWORD_FILE,
    MQTT_CA_FILE, MQTT_VIEWER_WSS_URL, MQTT_PUBLISHER_TLS_URL, MQTT_LEASE_SECONDS,
  } = env;
  if (![
    MQTT_MANAGEMENT_URL, MQTT_MANAGEMENT_USERNAME, MQTT_MANAGEMENT_PASSWORD_FILE,
    MQTT_CA_FILE, MQTT_VIEWER_WSS_URL, MQTT_PUBLISHER_TLS_URL, MQTT_LEASE_SECONDS,
  ].some(Boolean)) return;

  const url = endpoint(MQTT_MANAGEMENT_URL, 'mqtts:', 'MQTT_MANAGEMENT_URL');
  const viewerUrl = endpoint(MQTT_VIEWER_WSS_URL, 'wss:', 'MQTT_VIEWER_WSS_URL');
  const publisherUrl = endpoint(MQTT_PUBLISHER_TLS_URL, 'mqtts:', 'MQTT_PUBLISHER_TLS_URL');
  if (!MQTT_MANAGEMENT_USERNAME || !MQTT_MANAGEMENT_PASSWORD_FILE) {
    throw new Error('Configure MQTT_MANAGEMENT_USERNAME and the mounted MQTT_MANAGEMENT_PASSWORD_FILE.');
  }
  const lifetimeSeconds = Number(MQTT_LEASE_SECONDS ?? '300');
  if (!Number.isInteger(lifetimeSeconds) || lifetimeSeconds < 10 || lifetimeSeconds > 900) {
    throw new Error('MQTT_LEASE_SECONDS must be between 10 and 900.');
  }
  const password = (await readFile(MQTT_MANAGEMENT_PASSWORD_FILE, 'utf8')).trim();
  if (!password) throw new Error('The broker management secret is empty.');
  const ca = MQTT_CA_FILE ? await readFile(MQTT_CA_FILE) : undefined;
  const management: BrokerConfig = { url, username: MQTT_MANAGEMENT_USERNAME, password, ca };
  return { management, viewerUrl, publisherUrl, lifetimeSeconds };
}
