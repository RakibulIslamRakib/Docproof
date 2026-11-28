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

  await app.register(cors, {
    origin: true,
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
