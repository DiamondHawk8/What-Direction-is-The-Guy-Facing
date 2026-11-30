export type LeasePurpose = 'view' | 'publish';

export function deviceTopics(deviceId: string): [string, string] {
  const prefix = 'heading/v1/devices/' + deviceId;
  return [prefix + '/telemetry', prefix + '/status'];
}

export function deviceAcls(deviceId: string, purpose: LeasePurpose) {
  const actions = purpose === 'view'
    ? ['subscribeLiteral', 'publishClientReceive']
    : ['publishClientSend'];

  return actions.flatMap(acltype => deviceTopics(deviceId).map(topic => ({
    acltype, topic, allow: true, priority: 0,
  })));
}

export type BrokerIdentity = {
  deviceId: string;
  purpose: LeasePurpose;
  username: string;
  clientId: string;
  password: string;
};

export interface Broker {
  createIdentity(identity: BrokerIdentity): Promise<void>;
  removeIdentity(username: string): Promise<void>;
}
