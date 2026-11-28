import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@docproof/database';
import { updateLlmSettingsSchema } from '@docproof/shared';
import {
  clearStoredLlmApiKey,
  getPublicLlmSettings,
  upsertLlmSettings,
} from '../services/llm-settings.service.js';

export async function registerSettingsRoutes(
  app: FastifyInstance,
  prisma: PrismaClient,
): Promise<void> {
  app.get('/settings/llm', async () => {
    return getPublicLlmSettings(prisma);
  });

  app.put('/settings/llm', async (request, reply) => {
    const parsed = updateLlmSettingsSchema.safeParse(request.body);
    if (!parsed.success) {
      return reply.status(400).send({
        error: 'Invalid LLM settings payload',
        details: parsed.error.flatten(),
      });
    }

    const updated = await upsertLlmSettings(prisma, parsed.data);
    return updated;
  });

  app.delete('/settings/llm/key', async () => {
    return clearStoredLlmApiKey(prisma);
  });
}
