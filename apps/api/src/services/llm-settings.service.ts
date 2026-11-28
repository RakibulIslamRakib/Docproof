import type { PrismaClient } from '@docproof/database';
import type {
  LlmProviderType,
  LlmSettingsDto,
  UpdateLlmSettingsRequestDto,
} from '@docproof/shared';
import { decryptSecret, encryptSecret, maskApiKey } from './crypto.service.js';
import {
  resolveDefaultLlmConfig,
  type LlmConfig,
} from './gemini-extractor.service.js';

const SETTINGS_ID = 'default';

export async function resolveRuntimeLlmConfig(
  prisma: PrismaClient,
): Promise<LlmConfig> {
  const envConfig = resolveDefaultLlmConfig();
  const row = await prisma.llmSetting.findUnique({
    where: { id: SETTINGS_ID },
  });

  if (!row) {
    return envConfig;
  }

  let apiKey = envConfig.apiKey;
  if (row.encryptedApiKey && row.keyIv && row.keyAuthTag) {
    apiKey = decryptSecret({
      ciphertext: row.encryptedApiKey,
      iv: row.keyIv,
      authTag: row.keyAuthTag,
    });
  }

  return {
    provider: row.provider as LlmProviderType,
    model: row.model,
    baseUrl: row.baseUrl || undefined,
    apiKey,
  };
}

export async function getPublicLlmSettings(
  prisma: PrismaClient,
): Promise<LlmSettingsDto> {
  const envConfig = resolveDefaultLlmConfig();
  const row = await prisma.llmSetting.findUnique({
    where: { id: SETTINGS_ID },
  });

  if (!row) {
    return {
      provider: envConfig.provider,
      model: envConfig.model,
      baseUrl: envConfig.baseUrl ?? null,
      hasApiKey: Boolean(envConfig.apiKey),
      maskedApiKey: maskApiKey(envConfig.apiKey),
      source: 'env',
    };
  }

  let decryptedKey: string | null = null;
  if (row.encryptedApiKey && row.keyIv && row.keyAuthTag) {
    decryptedKey = decryptSecret({
      ciphertext: row.encryptedApiKey,
      iv: row.keyIv,
      authTag: row.keyAuthTag,
    });
  }

  const effectiveKey = decryptedKey || envConfig.apiKey || null;

  return {
    provider: row.provider as LlmProviderType,
    model: row.model,
    baseUrl: row.baseUrl ?? null,
    hasApiKey: Boolean(effectiveKey),
    maskedApiKey: maskApiKey(effectiveKey),
    source: decryptedKey ? 'database' : 'env',
  };
}

export async function upsertLlmSettings(
  prisma: PrismaClient,
  input: UpdateLlmSettingsRequestDto,
): Promise<LlmSettingsDto> {
  const existing = await prisma.llmSetting.findUnique({
    where: { id: SETTINGS_ID },
  });

  const normalizedBaseUrl =
    input.baseUrl && input.baseUrl.trim().length > 0
      ? input.baseUrl.trim()
      : null;

  let encryptedApiKey = existing?.encryptedApiKey ?? null;
  let keyIv = existing?.keyIv ?? null;
  let keyAuthTag = existing?.keyAuthTag ?? null;

  if (input.apiKey && input.apiKey.trim().length > 0) {
    const encrypted = encryptSecret(input.apiKey.trim());
    encryptedApiKey = encrypted.ciphertext;
    keyIv = encrypted.iv;
    keyAuthTag = encrypted.authTag;
  }

  await prisma.llmSetting.upsert({
    where: { id: SETTINGS_ID },
    create: {
      id: SETTINGS_ID,
      provider: input.provider,
      model: input.model.trim(),
      baseUrl: normalizedBaseUrl,
      encryptedApiKey,
      keyIv,
      keyAuthTag,
    },
    update: {
      provider: input.provider,
      model: input.model.trim(),
      baseUrl: normalizedBaseUrl,
      encryptedApiKey,
      keyIv,
      keyAuthTag,
    },
  });

  return getPublicLlmSettings(prisma);
}

export async function clearStoredLlmApiKey(
  prisma: PrismaClient,
): Promise<LlmSettingsDto> {
  await prisma.llmSetting.updateMany({
    where: { id: SETTINGS_ID },
    data: {
      encryptedApiKey: null,
      keyIv: null,
      keyAuthTag: null,
    },
  });

  return getPublicLlmSettings(prisma);
}
