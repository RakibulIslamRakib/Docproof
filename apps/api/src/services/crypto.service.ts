import {
  createCipheriv,
  createDecipheriv,
  randomBytes,
  scryptSync,
} from 'node:crypto';

export interface EncryptedPayload {
  ciphertext: string;
  iv: string;
  authTag: string;
}

const ALGORITHM = 'aes-256-gcm';
const AUTH_TAG_LENGTH = 16;
const IV_LENGTH = 12;
const KEY_SALT = 'docproof-llm-settings-v1';

function deriveKey(secret?: string): Buffer {
  const rawSecret = secret ?? process.env.ENCRYPTION_SECRET;
  if (process.env.NODE_ENV === 'production') {
    if (!rawSecret || rawSecret.length < 16) {
      throw new Error(
        'ENCRYPTION_SECRET must be set (min 16 chars) in production',
      );
    }
  }
  const effectiveSecret =
    rawSecret && rawSecret.length > 0
      ? rawSecret
      : 'docproof-local-dev-encryption-secret';
  return scryptSync(effectiveSecret, KEY_SALT, 32);
}

export function encryptSecret(plaintext: string, secret?: string): EncryptedPayload {
  const key = deriveKey(secret);
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });

  const encrypted = Buffer.concat([
    cipher.update(plaintext, 'utf8'),
    cipher.final(),
  ]);
  const authTag = cipher.getAuthTag();

  return {
    ciphertext: encrypted.toString('base64'),
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
  };
}

export function decryptSecret(
  payload: EncryptedPayload,
  secret?: string,
): string {
  const key = deriveKey(secret);
  const iv = Buffer.from(payload.iv, 'base64');
  const authTag = Buffer.from(payload.authTag, 'base64');
  const ciphertext = Buffer.from(payload.ciphertext, 'base64');

  if (iv.length !== IV_LENGTH) {
    throw new Error('Invalid encryption IV length');
  }
  if (authTag.length !== AUTH_TAG_LENGTH) {
    throw new Error('Invalid GCM auth tag length');
  }

  const decipher = createDecipheriv(ALGORITHM, key, iv, {
    authTagLength: AUTH_TAG_LENGTH,
  });
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}

export function maskApiKey(apiKey: string | null | undefined): string | null {
  if (!apiKey || apiKey.trim().length === 0) {
    return null;
  }
  const trimmed = apiKey.trim();
  if (trimmed.length < 12) {
    return '••••••••';
  }
  return `••••••••${trimmed.slice(-4)}`;
}
