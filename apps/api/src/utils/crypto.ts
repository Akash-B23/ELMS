import crypto from 'node:crypto';
import * as argon2 from 'argon2';
import { env } from '../config/env.js';
import { BusinessRuleError } from './errors.js';

export async function hashPassword(plain: string): Promise<string> {
  return argon2.hash(plain, {
    type: argon2.argon2id,
    memoryCost: 19456,
    timeCost: 2,
    parallelism: 1,
  });
}

export async function verifyPassword(hash: string, plain: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, plain);
  } catch {
    return false;
  }
}

export interface PasswordPolicyConfig {
  passwordMinLength: number;
  passwordRequireUpper: boolean;
  passwordRequireLower: boolean;
  passwordRequireNumber: boolean;
  passwordRequireSymbol: boolean;
}

export function validatePasswordAgainstPolicy(password: string, policy: PasswordPolicyConfig): void {
  const issues: string[] = [];
  if (password.length < policy.passwordMinLength) {
    issues.push(`Password must be at least ${policy.passwordMinLength} characters`);
  }
  if (policy.passwordRequireUpper && !/[A-Z]/.test(password)) {
    issues.push('Password must include at least one uppercase letter');
  }
  if (policy.passwordRequireLower && !/[a-z]/.test(password)) {
    issues.push('Password must include at least one lowercase letter');
  }
  if (policy.passwordRequireNumber && !/[0-9]/.test(password)) {
    issues.push('Password must include at least one digit');
  }
  if (policy.passwordRequireSymbol && !/[^A-Za-z0-9]/.test(password)) {
    issues.push('Password must include at least one special character');
  }
  if (issues.length > 0) {
    throw new BusinessRuleError('Password does not meet organization password policy', { issues });
  }
}

export function generateRandomToken(bytes = 32): string {
  return crypto.randomBytes(bytes).toString('hex');
}

export function sha256(value: string): string {
  return crypto.createHash('sha256').update(value).digest('hex');
}

export function encryptSecret(plaintext: string): string {
  const key = Buffer.from(env.ENCRYPTION_KEY, 'hex');
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return `${iv.toString('hex')}:${tag.toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptSecret(payload: string): string {
  const [ivHex, tagHex, dataHex] = payload.split(':');
  if (!ivHex || !tagHex || !dataHex) {
    throw new Error('Invalid encrypted secret payload');
  }
  const key = Buffer.from(env.ENCRYPTION_KEY, 'hex');
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  const decrypted = Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]);
  return decrypted.toString('utf8');
}
