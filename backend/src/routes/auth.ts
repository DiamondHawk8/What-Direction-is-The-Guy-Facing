import rateLimit from '@fastify/rate-limit';
import type { FastifyInstance } from 'fastify';
import type { AccountSessions } from '../auth/sessions.js';
import type { Revocations } from '../broker/jobs.js';

type Credentials = { login: string; password: string };

function credentialsSchema(minimumPasswordLength: number) {
  return {
    type: 'object',
    additionalProperties: false,
    required: ['login', 'password'],
    properties: {
      login: { type: 'string', minLength: 1, maxLength: 80 },
      password: { type: 'string', minLength: minimumPasswordLength, maxLength: 128 },
    },
  };
}

export async function registerAuthRoutes(app: FastifyInstance, sessions: AccountSessions, revocations?: Revocations) {
  await app.register(rateLimit, { global: false });

  app.post<{ Body: Credentials }>('/v1/auth/register', {
    schema: { body: credentialsSchema(12) },
    config: { rateLimit: { max: 5, timeWindow: '1 minute' } },
  }, async (request, reply) => {
    const { login, password } = request.body;
    return reply.code(201).send(await sessions.register(login, password));
  });

  app.post<{ Body: Credentials }>('/v1/auth/login', {
    schema: { body: credentialsSchema(1) },
    config: { rateLimit: { max: 8, timeWindow: '1 minute' } },
  }, async request => {
    const { login, password } = request.body;
    return sessions.login(login, password);
  });

  app.get('/v1/me', async request => (await sessions.authenticate(request.headers.authorization)).user);

  app.post('/v1/auth/logout', async (request, reply) => {
    const session = await sessions.authenticate(request.headers.authorization, 'logout');
    await sessions.logout(session);
    await revocations?.enforce({ sessionId: session.id });
    return reply.code(204).send();
  });
}
