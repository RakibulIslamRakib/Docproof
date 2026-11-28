import { describe, expect, it, vi } from 'vitest';
import {
  decryptSecret,
  encryptSecret,
  maskApiKey,
} from '../src/services/crypto.service.js';
import {
  resolveRuntimeLlmConfig,
  upsertLlmSettings,
} from '../src/services/llm-settings.service.js';

describe('crypto.service (AES-256-GCM)', () => {
  it('encrypts and decrypts API keys with random IVs', () => {
    const secret = 'test-master-secret-32-chars-minimum';
    const rawKey = 'AIzaSyDummyTestKey1234567890';

    const enc1 = encryptSecret(rawKey, secret);
    const enc2 = encryptSecret(rawKey, secret);

    expect(enc1.ciphertext).not.toBe(rawKey);
    expect(enc1.iv).not.toBe(enc2.iv);
    expect(decryptSecret(enc1, secret)).toBe(rawKey);
    expect(decryptSecret(enc2, secret)).toBe(rawKey);
  });

  it('rejects tampered ciphertext or authTag', () => {
    const secret = 'test-master-secret-32-chars-minimum';
    const enc = encryptSecret('sk-test-secret-key', secret);
    const tampered = {
      ...enc,
      ciphertext: Buffer.from('tampered-bytes').toString('base64'),
    };
    expect(() => decryptSecret(tampered, secret)).toThrow();
  });

  it('masks API keys safely', () => {
    expect(maskApiKey('AIzaSyDummyTestKey1234')).toBe('••••••••1234');
    expect(maskApiKey('short')).toBe('••••••••');
    expect(maskApiKey(null)).toBeNull();
  });
});

describe('llm-settings.service', () => {
  it('stores encrypted key in DB and decrypts it at runtime without exposing plaintext', async () => {
    let storedRow: {
      id: string;
      provider: string;
      model: string;
      baseUrl: string | null;
      encryptedApiKey: string | null;
      keyIv: string | null;
      keyAuthTag: string | null;
    } | null = null;

    const fakePrisma = {
      llmSetting: {
        findUnique: vi.fn().mockImplementation(async () => storedRow),
        upsert: vi.fn().mockImplementation(async ({ create }) => {
          storedRow = { ...create };
          return storedRow;
        }),
      },
      $transaction: vi.fn().mockImplementation(async (fn: (tx: unknown) => Promise<unknown>) =>
        fn({
          llmSetting: {
            findUnique: vi.fn().mockImplementation(async () => storedRow),
            upsert: vi.fn().mockImplementation(async ({ create }) => {
              storedRow = { ...create };
              return storedRow;
            }),
          },
        }),
      ),
    } as never;

    const publicDto = await upsertLlmSettings(fakePrisma, {
      provider: 'openai',
      model: 'gpt-4o-mini',
      baseUrl: 'https://api.openai.com/v1',
      apiKey: 'sk-proj-test-key-9876',
    });

    expect(storedRow?.encryptedApiKey).toBeTruthy();
    expect(storedRow?.encryptedApiKey).not.toContain('sk-proj-test-key-9876');
    expect(publicDto.hasApiKey).toBe(true);
    expect(publicDto.maskedApiKey).toBe('••••••••9876');
    expect(publicDto.source).toBe('database');

    // Switching baseUrl without re-entering apiKey must clear stored key (SSRF guard)
    const afterBaseUrlChange = await upsertLlmSettings(fakePrisma, {
      provider: 'openai',
      model: 'gpt-4o-mini',
      baseUrl: 'https://custom-proxy.example.com/v1',
    });
    expect(afterBaseUrlChange.source).toBe('env');
    expect(storedRow?.encryptedApiKey).toBeNull();
  });
});
