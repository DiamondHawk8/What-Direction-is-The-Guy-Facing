import type { IClientOptions, MqttClient } from 'mqtt';
import { topics } from '../core/contract.ts';
import { ConnectionSetupError, RetryableConnectionSetupError, validateConnection } from './connection.ts';
import type { MqttConnection } from './connection.ts';
import type { ConnectionState, FeedSink, HeadingFeed } from './types.ts';

export type MqttClientFactory = (url: string, options: IClientOptions) => MqttClient;
export type ConnectionProvider = (signal: AbortSignal) => MqttConnection | Promise<MqttConnection>;

const RETRY_MS = 2000;
const MAX_RETRY_MS = 30_000;
const SUBSCRIBE_TIMEOUT_MS = 10_000;
const ADMINISTRATIVE_DISCONNECT = 152;

// MQTT reason codes: unavailable, busy, shutting down, keepalive timeout,
// and connection-rate limiting. All other protocol failures stay closed.
const RETRYABLE_REASON_CODES = new Set([3, 136, 137, 139, 141, 159]);
const RETRYABLE_NETWORK_CODES = new Set([
  'ECONNRESET', 'ECONNREFUSED', 'ECONNABORTED', 'ETIMEDOUT',
  'EHOSTUNREACH', 'ENETUNREACH', 'ENETDOWN', 'EPIPE', 'EAI_AGAIN',
]);

function isRetryableError(error: unknown, authenticated = false): boolean {
  if (error instanceof ConnectionSetupError || !error || typeof error !== 'object') return false;
  const { code, message } = error as { code?: unknown; message?: unknown };
  // Explicit codes take precedence over text, including permission and TLS codes.
  if (typeof code === 'number') return RETRYABLE_REASON_CODES.has(code);
  if (typeof code === 'string') return RETRYABLE_NETWORK_CODES.has(code);
  if (typeof message !== 'string') return false;
  if (/^(keepalive timeout|connack timeout)$/i.test(message)) return true;
  // Before CONNACK, an opaque WebSocket error might be a TLS/auth failure.
  return authenticated && message === 'WebSocket error';
}

export class MqttFeed implements HeadingFeed {
  readonly kind = 'mqtt' as const;
  private readonly deviceId: string;
  private readonly getConnection: ConnectionProvider;
  private readonly createClient: MqttClientFactory;
  private sink: FeedSink | null = null;
  private client: MqttClient | null = null;
  private request: AbortController | null = null;
  private generation = 0;
  private retry: ReturnType<typeof setTimeout> | null = null;
  private expiry: ReturnType<typeof setTimeout> | null = null;
  private subscriptionTimeout: ReturnType<typeof setTimeout> | null = null;
  private nextRetryMs = RETRY_MS;

  constructor(deviceId: string, getConnection: ConnectionProvider, createClient: MqttClientFactory) {
    topics(deviceId); // Validate before any network activity
    this.deviceId = deviceId;
    this.getConnection = getConnection;
    this.createClient = createClient;
  }

  start(sink: FeedSink): void {
    this.stop();
    this.sink = sink;
    void this.connect();
  }

  private emit(state: ConnectionState, detail: string): void {
    this.sink?.({ type: 'connection', state, detail });
  }

  private release(): void {
    this.generation++;
    this.request?.abort();
    this.request = null;
    if (this.retry) clearTimeout(this.retry);
    if (this.expiry) clearTimeout(this.expiry);
    if (this.subscriptionTimeout) clearTimeout(this.subscriptionTimeout);
    this.retry = this.expiry = this.subscriptionTimeout = null;
    const client = this.client;
    this.client = null;
    if (client) {
      client.removeAllListeners();
      client.on('error', () => {});
      client.end(true);
    }
  }

  private fail(detail: string): void {
    this.release();
    this.emit('error', detail);
  }

  private scheduleRetry(detail: string): void {
    // Own the retry here rather than relying on a later close event. Releasing
    // invalidates that socket's callbacks, so error → close schedules only once.
    this.release();
    if (!this.sink) return;
    const delay = this.nextRetryMs;
    this.nextRetryMs = Math.min(delay * 2, MAX_RETRY_MS);
    this.emit('disconnected', detail + ' Retrying in ' + delay / 1000 + ' seconds with fresh authorization.');
    this.retry = setTimeout(() => void this.connect(), delay);
  }

  private handleError(error: unknown, authenticated = false): void {
    if (isRetryableError(error, authenticated)) {
      this.scheduleRetry('The MQTT connection was interrupted.');
    } else {
      this.fail('MQTT connection failed. Check the address, TLS certificate, and broker permissions.');
    }
  }

  private async connect(): Promise<void> {
    this.release();
    if (!this.sink) return;
    const generation = this.generation;
    const current = () => this.sink !== null && generation === this.generation;
    this.request = new AbortController();
    this.emit('connecting', 'Authorizing and connecting to the selected device.');
    try {
      const supplied = await this.getConnection(this.request.signal);
      if (!current()) return;
      const connection = validateConnection(supplied, this.deviceId);
      const requestedTopics = Object.values(topics(this.deviceId));
      let ready = false;
      let authenticated = false;
      const client = this.createClient(connection.url, {
        clientId: connection.clientId,
        username: connection.username,
        password: connection.password,
        protocolVersion: 5,
        clean: true,
        properties: { sessionExpiryInterval: 0, maximumPacketSize: 65_536 },
        reconnectPeriod: 0, // Reauthorize prior to each reconnect.
        resubscribe: false,
        queueQoSZero: false,
        connectTimeout: 10_000,
        keepalive: 20,
        rejectUnauthorized: true,
        forceNativeWebSocket: true,
        timerVariant: 'native',
        log: () => {}, // Never log URLs, credentials, or received payloads
      });
      this.client = client;
      if (connection.expiresAt !== undefined) {
        this.expiry = setTimeout(() => {
          if (current()) void this.connect();
        }, Math.min(connection.expiresAt - Date.now(), 2_147_483_647));
      }
      client.on('connect', () => {
        if (!current()) return;
        authenticated = true;
        this.subscriptionTimeout = setTimeout(() => {
          if (current()) this.scheduleRetry('The broker did not confirm device subscriptions.');
        }, SUBSCRIBE_TIMEOUT_MS);

        client.subscribe(requestedTopics, { qos: 1, rap: true, rh: 0 }, (error, granted) => {
          if (!current()) return;
          if (this.subscriptionTimeout) clearTimeout(this.subscriptionTimeout);
          this.subscriptionTimeout = null;
          if (error) {
            this.handleError(error, authenticated);
            return;
          }
          const allowed = granted?.length === requestedTopics.length &&
            requestedTopics.every(topic => granted.some(item => item.topic === topic && item.qos >= 0 && item.qos <= 2));
          if (!allowed) {
            this.fail('The broker denied access to one or more device topics.');
            return;
          }
          ready = true;
          this.nextRetryMs = RETRY_MS;
          this.emit('connected', 'Subscribed. Waiting for fresh telemetry.');
        });
      });
      client.on('message', (topic, payload, packet) => {
        if (!current() || !ready || !requestedTopics.includes(topic) || payload.length > 16_384) return;
        if (connection.expiresAt !== undefined && Date.now() >= connection.expiresAt) {
          void this.connect();
          return;
        }
        this.sink?.({ type: 'packet', topic, payload: payload.toString(), retained: packet.retain });
      });
      client.on('error', error => {
        if (current()) this.handleError(error, authenticated);
      });
      client.on('disconnect', packet => {
        if (!current()) return;
        if (packet.reasonCode === ADMINISTRATIVE_DISCONNECT) {
          // The broker can end an expired or revoked lease. Check access again with the API.
          this.scheduleRetry('The broker ended this lease.');
          return;
        }
        if (packet.reasonCode === 0 || packet.reasonCode === undefined || RETRYABLE_REASON_CODES.has(packet.reasonCode)) {
          this.scheduleRetry('The broker disconnected the viewer.');
        } else {
          this.fail('The broker ended access. Check the device permissions and connection configuration.');
        }
      });
      client.on('close', () => {
        if (!current()) return;
        this.scheduleRetry('Connection lost.');
      });
    } catch (error) {
      if (!current()) return;
      if (error instanceof RetryableConnectionSetupError) {
        this.scheduleRetry(error.message);
      } else if (error instanceof ConnectionSetupError) {
        this.fail(error.message);
      } else {
        this.handleError(error);
      }
    }
  }

  stop(): void {
    this.sink = null;
    this.release();
    this.nextRetryMs = RETRY_MS;
  }
}
