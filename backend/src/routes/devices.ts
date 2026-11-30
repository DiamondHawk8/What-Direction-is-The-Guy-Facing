import type { FastifyInstance, FastifyRequest } from 'fastify';
import type { AccountSessions } from '../auth/sessions.js';
import type { Revocations } from '../broker/jobs.js';
import type { ManagedLeases } from '../broker/leases.js';
import type { LeasePurpose } from '../broker/policy.js';
import { DEVICE_ID_PATTERN, UUID_PATTERN } from '../devices.js';
import type { DeviceStore } from '../devices.js';
import { HttpError } from '../httpError.js';

type DeviceParams = { deviceId: string };
type ShareParams = DeviceParams & { shareId: string };
type ShareBody = { viewerId: string; role: 'viewer' };

const deviceId = { type: 'string', maxLength: 64, pattern: DEVICE_ID_PATTERN };
const uuid = { type: 'string', minLength: 36, maxLength: 36, pattern: UUID_PATTERN };

const deviceParams = {
  type: 'object',
  required: ['deviceId'],
  properties: { deviceId },
};

const shareParams = {
  type: 'object',
  required: ['deviceId', 'shareId'],
  properties: { deviceId, shareId: uuid },
};

const shareBody = {
  type: 'object',
  additionalProperties: false,
  required: ['viewerId', 'role'],
  properties: { viewerId: uuid, role: { const: 'viewer' } },
};

export function registerDeviceRoutes(
  app: FastifyInstance,
  sessions: AccountSessions,
  devices: DeviceStore,
  revocations?: Revocations,
  leases?: ManagedLeases,
): void {
  async function callerId(request: FastifyRequest): Promise<string> {
    const session = await sessions.authenticate(request.headers.authorization);
    return session.user.id;
  }

  app.get('/v1/devices', async request => {
    const accountId = await callerId(request);
    return { devices: await devices.listVisible(accountId) };
  });

  app.get<{ Params: DeviceParams }>('/v1/devices/:deviceId/shares', {
    schema: { params: deviceParams },
  }, async request => {
    const accountId = await callerId(request);
    return { shares: await devices.listShares(request.params.deviceId, accountId) };
  });

  app.post<{ Params: DeviceParams; Body: ShareBody }>('/v1/devices/:deviceId/shares', {
    schema: { params: deviceParams, body: shareBody },
  }, async (request, reply) => {
    const accountId = await callerId(request);
    await devices.grantShare(request.params.deviceId, accountId, request.body.viewerId);
    return reply.code(204).send();
  });

  app.delete<{ Params: ShareParams }>('/v1/devices/:deviceId/shares/:shareId', {
    schema: { params: shareParams },
  }, async (request, reply) => {
    const accountId = await callerId(request);
    const { deviceId, shareId } = request.params;
    await devices.removeShare(deviceId, accountId, shareId);
    await revocations?.enforce({ shareId });
    return reply.code(204).send();
  });

  function registerLeaseRoute(path: string, purpose: LeasePurpose) {
    app.post<{ Params: DeviceParams }>(path, {
      schema: { params: deviceParams, body: { type: 'object', additionalProperties: false } },
    }, async request => {
      const session = await sessions.authenticate(request.headers.authorization);
      if (!leases) throw new HttpError(503, 'Managed MQTT is unavailable.');
      return leases.issue(session, request.params.deviceId, purpose);
    });
  }

  registerLeaseRoute('/v1/devices/:deviceId/mqtt-session', 'view');
  registerLeaseRoute('/v1/devices/:deviceId/publisher-session', 'publish');
}
