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
const VALID_PROVIDERS = new Set<LlmProviderType>(['gemini', 'openai', 'anthropic']);

function normalizeProvider(raw: string): LlmProviderType {
  return VALID_PROVIDERS.has(raw as LlmProviderType)
    ? (raw as LlmProviderType)
    : 'gemini';
}

function resolveEnvApiKeyForProvider(provider: LlmProviderType): string {
  const envProvider = (process.env.LLM_PROVIDER || 'gemini') as LlmProviderType;
  if (provider === 'openai') {
    return (
      (envProvider === 'openai' ? process.env.LLM_API_KEY : undefined) ||
      process.env.OPENAI_API_KEY ||
      ''
    );
  }
  if (provider === 'anthropic') {
    return (
      (envProvider === 'anthropic' ? process.env.LLM_API_KEY : undefined) ||
      process.env.ANTHROPIC_API_KEY ||
      ''
    );
  }
  return (
    (envProvider === 'gemini' ? process.env.LLM_API_KEY : undefined) ||
    process.env.GEMINI_API_KEY ||
    ''
  );
}

export async function resolveRuntimeLlmConfig(
  prisma: PrismaClient,
): Promise<LlmConfig> {
  const row = await prisma.llmSetting.findUnique({
    where: { id: SETTINGS_ID },
  });

  if (!row) {
    return resolveDefaultLlmConfig();
  }

  const provider = normalizeProvider(row.provider);
  let apiKey = resolveEnvApiKeyForProvider(provider);

  if (row.encryptedApiKey && row.keyIv && row.keyAuthTag) {
    apiKey = decryptSecret({
      ciphertext: row.encryptedApiKey,
      iv: row.keyIv,
      authTag: row.keyAuthTag,
    });
  }

  return {
    provider,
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

  const provider = normalizeProvider(row.provider);
  let decryptedKey: string | null = null;
  if (row.encryptedApiKey && row.keyIv && row.keyAuthTag) {
    try {
      decryptedKey = decryptSecret({
        ciphertext: row.encryptedApiKey,
        iv: row.keyIv,
        authTag: row.keyAuthTag,
      });
    } catch {
      decryptedKey = null;
    }
  }

  const envKey = resolveEnvApiKeyForProvider(provider);
  const effectiveKey = decryptedKey || envKey || null;

  return {
    provider,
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
  const normalizedBaseUrl =
    input.baseUrl && input.baseUrl.trim().length > 0
      ? input.baseUrl.trim()
      : null;

  await prisma.$transaction(async (tx) => {
    const existing = await tx.llmSetting.findUnique({
      where: { id: SETTINGS_ID },
    });

    const destinationChanged =
      existing !== null &&
      (existing.provider !== input.provider ||
        (existing.baseUrl ?? null) !== normalizedBaseUrl);

    let encryptedApiKey = destinationChanged
      ? null
      : (existing?.encryptedApiKey ?? null);
    let keyIv = destinationChanged ? null : (existing?.keyIv ?? null);
    let keyAuthTag = destinationChanged ? null : (existing?.keyAuthTag ?? null);

    if (input.apiKey && input.apiKey.trim().length > 0) {
      const encrypted = encryptSecret(input.apiKey.trim());
      encryptedApiKey = encrypted.ciphertext;
      keyIv = encrypted.iv;
      keyAuthTag = encrypted.authTag;
    }

    await tx.llmSetting.upsert({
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
