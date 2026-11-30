import Fastify, { LogController } from 'fastify';

type AppOptions = {
  checkReady: () => Promise<void>;
  close?: () => Promise<void>;
  log?: boolean;
};

export function buildApp({ checkReady, close, log = false }: AppOptions) {
  const app = Fastify({
    logger: log,
    logController: new LogController({ disableRequestLogging: true }),
    bodyLimit: 16_384,
  });
  if (close) app.addHook('onClose', close);

  app.setErrorHandler((error, request, reply) => {
    const status = typeof error === 'object' && error !== null && 'statusCode' in error
      ? error.statusCode
      : undefined;
    if (typeof status === 'number' && status >= 400 && status < 500) {
      return reply.code(status).send({ error: 'Invalid request.' });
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
  return app;
}
