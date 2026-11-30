import Fastify, { LogController } from 'fastify';
import type { AccountSessions } from './auth/sessions.js';
import type { Revocations } from './broker/jobs.js';
import type { ManagedLeases } from './broker/leases.js';
import type { DeviceStore } from './devices.js';
import { HttpError } from './httpError.js';
import { registerAuthRoutes } from './routes/auth.js';
import { registerDeviceRoutes } from './routes/devices.js';

type AppOptions = {
  checkReady: () => Promise<void>;
  close?: () => Promise<void>;
  log?: boolean;
  sessions?: AccountSessions;
  devices?: DeviceStore;
  revocations?: Revocations;
  leases?: ManagedLeases;
};

export function buildApp({ checkReady, close, log = false, sessions, devices, revocations, leases }: AppOptions) {
  const app = Fastify({
    logger: log,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 16_384,
    ajv: { customOptions: { coerceTypes: false, removeAdditional: false } },
  });
  if (close) app.addHook('onClose', close);
  app.addHook('onRequest', async (_request, reply) => {
    reply.header('Cache-Control', 'no-store');
  });

  app.setErrorHandler((error, request, reply) => {
    if (error instanceof HttpError) return reply.code(error.statusCode).send({ error: error.message });
    const status = typeof error === 'object' && error !== null && 'statusCode' in error
      ? error.statusCode
      : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: status === 429 ? 'Too many attempts. Try again shortly.' : 'Invalid request.' });
    }
    request.log.error({ requestId: request.id }, 'Request failed');
    return reply.code(500).send({ error: 'Internal error.' });
  });

  app.get('/health/live', async () => ({ status: 'alive' }));
  app.get('/health/ready', async (_request, reply) => {
    try {
      await checkReady();
      return { status: 'ready' };
    } catch {
      return reply.code(503).send({ status: 'unavailable' });
    }
  });
  if (sessions) app.register(instance => registerAuthRoutes(instance, sessions, revocations));
  if (sessions && devices) registerDeviceRoutes(app, sessions, devices, revocations, leases);
  return app;
}
