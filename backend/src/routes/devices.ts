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
type ViewerParams = DeviceParams & { username: string };
type ViewerBody = { blocked: boolean };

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

const viewerParams = {
  type: 'object',
  required: ['deviceId', 'username'],
  properties: { deviceId, username: { type: 'string', maxLength: 80 } },
};

const viewerBody = {
  type: 'object',
  additionalProperties: false,
  required: ['blocked'],
  properties: { blocked: { type: 'boolean' } },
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

  app.get<{ Params: DeviceParams }>('/v1/devices/:deviceId/viewers', {
    schema: { params: deviceParams },
  }, async request => {
    const ownerId = await callerId(request);
    return { viewers: await devices.listViewers(request.params.deviceId, ownerId) };
  });

  app.put<{ Params: ViewerParams; Body: ViewerBody }>('/v1/devices/:deviceId/viewers/:username', {
    schema: { params: viewerParams, body: viewerBody },
  }, async (request, reply) => {
    const ownerId = await callerId(request);
    const { deviceId, username } = request.params;
    const viewerId = await devices.setViewerBlocked(deviceId, ownerId, username, request.body.blocked);
    try {
      await revocations?.enforce({ deviceId, viewerId });
    } catch (error) {
      // A pending removal stays in the durable queue. Report the committed access state below.
      if (!(error instanceof HttpError) || error.statusCode !== 503) throw error;
    }
    const viewer = await devices.viewerStatus(deviceId, viewerId);
    return reply.code(viewer.cleanupPending ? 202 : 200).send(viewer);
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
