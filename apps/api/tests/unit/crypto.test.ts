import { describe, expect, it, beforeAll } from 'vitest';

beforeAll(() => {
  process.env.DATABASE_URL ??= 'postgresql://elms:elms_dev_password@localhost:5432/elms_dev';
  process.env.JWT_ACCESS_SECRET ??= 'unit-test-access-secret-at-least-32-chars-long';
  process.env.JWT_REFRESH_SECRET ??= 'unit-test-refresh-secret-at-least-32-chars-long';
  process.env.COOKIE_SECRET ??= 'unit-test-cookie-secret-at-least-32-chars-long';
  process.env.ENCRYPTION_KEY ??= '0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef';
});

describe('Crypto & Password Policy Utils', () => {
  it('hashes and verifies Argon2id passwords', async () => {
    const { hashPassword, verifyPassword } = await import('../../src/utils/crypto.js');
    const hash = await hashPassword('ElmsSecure@2026');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(await verifyPassword(hash, 'ElmsSecure@2026')).toBe(true);
    expect(await verifyPassword(hash, 'WrongPassword1!')).toBe(false);
  });

  it('enforces configurable password complexity policy', async () => {
    const { validatePasswordAgainstPolicy } = await import('../../src/utils/crypto.js');
    const policy = {
      passwordMinLength: 10,
      passwordRequireUpper: true,
      passwordRequireLower: true,
      passwordRequireNumber: true,
      passwordRequireSymbol: true,
    };

    expect(() => validatePasswordAgainstPolicy('ValidPass1!', policy)).not.toThrow();
    expect(() => validatePasswordAgainstPolicy('short1!', policy)).toThrow();
    expect(() => validatePasswordAgainstPolicy('alllowercase1!', policy)).toThrow();
    expect(() => validatePasswordAgainstPolicy('NoDigitsHere!!', policy)).toThrow();
    expect(() => validatePasswordAgainstPolicy('NoSymbols12345', policy)).toThrow();
  });

  it('encrypts and decrypts MFA secrets with AES-256-GCM', async () => {
    const { encryptSecret, decryptSecret } = await import('../../src/utils/crypto.js');
    const secret = 'JBSWY3DPEHPK3PXP';
    const cipher = encryptSecret(secret);
    expect(cipher).not.toContain(secret);
    expect(decryptSecret(cipher)).toBe(secret);
  });
});
