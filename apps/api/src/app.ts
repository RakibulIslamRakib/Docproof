import Fastify, { type FastifyInstance } from 'fastify';
import cors from '@fastify/cors';
import multipart from '@fastify/multipart';
import type { Queue } from 'bullmq';
import type { PrismaClient } from '@docproof/database';
import type { ExtractionJobPayload } from './queue/extraction.queue.js';
import { registerDocumentRoutes } from './routes/documents.routes.js';
import { registerSettingsRoutes } from './routes/settings.routes.js';

export interface BuildAppOptions {
  prisma: PrismaClient;
  queue: Pick<Queue<ExtractionJobPayload>, 'add' | 'getJob'>;
  uploadDir: string;
}

export async function buildApp(options: BuildAppOptions): Promise<FastifyInstance> {
  const app = Fastify({ logger: true });

  const allowedOrigins = process.env.CORS_ORIGIN
    ? process.env.CORS_ORIGIN.split(',').map((o) => o.trim())
    : ['http://localhost:3000', 'http://127.0.0.1:3000'];

  await app.register(cors, {
    origin: allowedOrigins,
  });

  await app.register(multipart, {
    limits: {
      fileSize: 25 * 1024 * 1024,
    },
  });

  await registerDocumentRoutes(app, options);
  await registerSettingsRoutes(app, options.prisma);

  return app;
}
