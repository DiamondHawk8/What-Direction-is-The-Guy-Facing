import { loadManagedMqttConfig } from '../broker/config.js';
import { DynsecBroker } from '../broker/dynsec.js';

try {
  const mqtt = await loadManagedMqttConfig();
  if (!mqtt) throw new Error('Missing managed MQTT configuration.');
  await new DynsecBroker(mqtt.management).configureDefaults();
  console.log('Broker defaults deny sending, delivery, and subscriptions.');
} catch {
  console.error('Broker setup failed. Check TLS trust, management credentials, and both broker plugins.');
  process.exitCode = 1;
}
