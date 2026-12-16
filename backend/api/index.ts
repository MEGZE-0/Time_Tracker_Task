import type { IncomingMessage, ServerResponse } from 'node:http';
import { buildApp } from '../src/app.js';

const app = buildApp({ swaggerUi: false });

export default async function handler(request: IncomingMessage, response: ServerResponse) {
  const fastify = await app;
  await fastify.ready();
  fastify.server.emit('request', request, response);
}
