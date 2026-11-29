import type { FastifyInstance } from 'fastify';
import type { PrismaClient } from '@docproof/database';
import { updateLlmSettingsSchema } from '@docproof/shared';
import {
  clearStoredLlmApiKey,
  getPublicLlmSettings,
  resolveRuntimeLlmConfig,
  upsertLlmSettings,
} from '../services/llm-settings.service.js';
import { createLlmClient } from '../services/gemini-extractor.service.js';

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

  app.post('/settings/llm/test', async () => {
    const started = Date.now();
    try {
      const config = await resolveRuntimeLlmConfig(prisma);
      const client = createLlmClient(config);
      await client.completeJson('Return JSON: {"ok":true}');
      return {
        ok: true,
        provider: config.provider,
        model: config.model,
        latencyMs: Date.now() - started,
      };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'LLM connection test failed',
        latencyMs: Date.now() - started,
      };
    }
  });
}
