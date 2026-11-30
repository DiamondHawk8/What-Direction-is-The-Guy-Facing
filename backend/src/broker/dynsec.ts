import { randomBytes, randomUUID } from 'node:crypto';
import { connect } from 'mqtt';
import type { MqttClient } from 'mqtt';
import { deviceAcls } from './policy.js';
import type { Broker, BrokerIdentity } from './policy.js';

const securityTopic = '$CONTROL/dynamic-security/v1';
const guardTopic = '$CONTROL/wditgf/lease-guard/v1';
const timeoutMs = 5_000;
const denyByDefault = ['publishClientSend', 'publishClientReceive', 'subscribe'];
const defaultAcls = denyByDefault.map(acltype => ({ acltype, allow: false }));

type Response = { command?: string; correlationData?: string; error?: string; data?: unknown };

export type BrokerConfig = { url: string; username: string; password: string; ca?: Buffer };

function record(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

class BrokerControl {
  constructor(private readonly client: MqttClient, private readonly signal: AbortSignal) {}

  private exchange(topic: string, payload: string, match: (payload: string) => Response | undefined): Promise<Response> {
    this.signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const onAbort = () => {
        cleanup();
        reject(new Error('Broker confirmation timed out.'));
      };
      const onMessage = (receivedTopic: string, data: Buffer) => {
        if (receivedTopic !== topic + '/response') return;
        const response = match(data.toString());
        if (!response) return;
        cleanup();
        resolve(response);
      };
      const cleanup = () => {
        this.client.off('message', onMessage);
        this.signal.removeEventListener('abort', onAbort);
      };
      this.client.on('message', onMessage);
      this.signal.addEventListener('abort', onAbort, { once: true });
      this.client.publish(topic, payload, { qos: 1 }, error => {
        if (error) {
          cleanup();
          reject(new Error('Broker control request failed.'));
        }
      });
    });
  }

  async command(command: string, parameters: Record<string, unknown> = {}, expectedError?: string): Promise<Response> {
    const correlationData = randomUUID();
    const payload = JSON.stringify({ commands: [{ ...parameters, command, correlationData }] });
    const response = await this.exchange(securityTopic, payload, message => {
      try {
        const responses = record(JSON.parse(message)).responses;
        if (!Array.isArray(responses)) return;
        return responses.find(item => item?.correlationData === correlationData && item?.command === command);
      } catch {
        return;
      }
    });
    if (response.error && response.error !== expectedError) throw new Error('Broker rejected the control request.');
    return response;
  }

  async guard(username?: string): Promise<void> {
    const nonce = randomBytes(16).toString('hex');
    await this.exchange(guardTopic, username ? nonce + ' ' + username : nonce, message =>
      message === nonce ? {} : undefined);
  }
}

export class DynsecBroker implements Broker {
  constructor(private readonly config: BrokerConfig) {}

  private async withControl(work: (control: BrokerControl) => Promise<void>): Promise<void> {
    const client = connect(this.config.url, {
      clientId: 'wditgf-control-' + randomUUID(),
      username: this.config.username,
      password: this.config.password,
      ca: this.config.ca,
      rejectUnauthorized: true,
      protocolVersion: 5,
      clean: true,
      reconnectPeriod: 0,
      connectTimeout: timeoutMs,
      log: () => {},
    });
    client.on('error', () => {});
    const deadline = AbortSignal.timeout(timeoutMs);
    try {
      await new Promise<void>((resolve, reject) => {
        const failed = () => {
          cleanup();
          reject(new Error('Broker connection failed.'));
        };
        const connected = () => {
          cleanup();
          resolve();
        };
        const cleanup = () => {
          client.off('connect', connected).off('error', failed).off('close', failed);
          deadline.removeEventListener('abort', failed);
        };
        client.once('connect', connected).once('error', failed).once('close', failed);
        deadline.addEventListener('abort', failed, { once: true });
      });
      const subscribe = client.subscribeAsync([securityTopic + '/response', guardTopic + '/response'], { qos: 1 });
      const grants = await new Promise<Awaited<typeof subscribe>>((resolve, reject) => {
        const abort = () => reject(new Error('Broker subscriptions timed out.'));
        deadline.addEventListener('abort', abort, { once: true });
        void subscribe.then(resolve, reject).finally(() => deadline.removeEventListener('abort', abort));
      });
      if (grants.length !== 2 || grants.some(grant => grant.qos > 1)) {
        throw new Error('Broker control subscriptions were denied.');
      }
      await work(new BrokerControl(client, deadline));
    } finally {
      client.end(true);
    }
  }

  async configureDefaults(): Promise<void> {
    await this.withControl(async control => {
      await control.guard();
      await control.command('setDefaultACLAccess', { acls: defaultAcls });
    });
  }

  async createIdentity(identity: BrokerIdentity): Promise<void> {
    await this.withControl(async control => {
      await control.guard();
      const defaults = record((await control.command('getDefaultACLAccess')).data).acls;
      if (!Array.isArray(defaults) || !denyByDefault.every(
        action => defaults.some(acl => acl?.acltype === action && acl.allow === false),
      )) {
        throw new Error('The broker must deny unmanaged topic access by default.');
      }

      const rolename = 'wditgf-' + identity.purpose + '-' + identity.deviceId;
      const acls = deviceAcls(identity.deviceId, identity.purpose);
      await control.command('createRole', { rolename, allowwildcardsubs: false, acls }, 'Role already exists');
      const role = record(record((await control.command('getRole', { rolename })).data).role);
      const currentAcls = role.acls;
      if (role.allowwildcardsubs !== false || !Array.isArray(currentAcls) || currentAcls.length !== acls.length ||
          !acls.every(expected => currentAcls.some(actual => actual?.acltype === expected.acltype &&
            actual.topic === expected.topic && actual.allow === true))) {
        throw new Error('The existing broker role differs from the device policy.');
      }
      await control.command('createClient', {
        username: identity.username,
        clientid: identity.clientId,
        password: identity.password,
        roles: [{ rolename, priority: 0 }],
      });
    });
  }

  async removeIdentity(username: string): Promise<void> {
    await this.withControl(async control => {
      await control.command('disableClient', { username }, 'Client not found');
      const removed = await control.command('deleteClient', { username }, 'Client not found');
      if (removed.error) {
        // Resave if a prior attempt deleted in memory but could not write to disk.
        await control.command('setDefaultACLAccess', { acls: defaultAcls });
      }
      await control.guard(username);
    });
  }
}
