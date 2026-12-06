import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { env } from '../config/env.js';
import { BusinessRuleError, NotFoundError } from './errors.js';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

function matchesMagicBytes(buffer: Buffer, mimeType: string): boolean {
  if (buffer.length < 4) return false;
  switch (mimeType) {
    case 'application/pdf':
      return buffer.subarray(0, 5).toString('ascii') === '%PDF-';
    case 'image/png':
      return (
        buffer[0] === 0x89 &&
        buffer[1] === 0x50 &&
        buffer[2] === 0x4e &&
        buffer[3] === 0x47
      );
    case 'image/jpeg':
      return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
    case 'image/webp':
      return (
        buffer.length >= 12 &&
        buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buffer.subarray(8, 12).toString('ascii') === 'WEBP'
      );
    default:
      return false;
  }
}

export function sanitizeFileName(raw: string): string {
  const base = path.basename(raw).replace(/[^a-zA-Z0-9._-]/g, '_');
  return base.slice(0, 180) || 'attachment';
}

export function validateAttachmentUpload(file: {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}) {
  if (!ALLOWED_MIME_TYPES.has(file.mimetype)) {
    throw new BusinessRuleError(
      `Unsupported attachment file type '${file.mimetype}'. Allowed: PDF, PNG, JPEG, WEBP.`,
    );
  }
  if (file.size <= 0 || file.size > MAX_ATTACHMENT_BYTES) {
    throw new BusinessRuleError('Attachment must be between 1 byte and 5 MB.');
  }
  if (!matchesMagicBytes(file.buffer, file.mimetype)) {
    throw new BusinessRuleError(
      'Attachment file signature does not match its declared MIME type.',
    );
  }
}

function getUploadRoot(): string {
  return path.resolve(process.cwd(), env.LOCAL_UPLOAD_DIR);
}

export async function savePrivateAttachment(
  organizationId: string,
  leaveApplicationId: string,
  originalName: string,
  buffer: Buffer,
): Promise<{ storageKey: string; safeFileName: string }> {
  const safeFileName = sanitizeFileName(originalName);
  const ext = path.extname(safeFileName).toLowerCase() || '.bin';
  const relativeKey = path.posix.join(
    organizationId,
    leaveApplicationId,
    `${randomUUID()}${ext}`,
  );
  const root = getUploadRoot();
  const fullPath = path.resolve(root, relativeKey);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new BusinessRuleError('Invalid attachment storage path');
  }

  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
  return { storageKey: relativeKey, safeFileName };
}

export async function readPrivateAttachment(storageKey: string): Promise<Buffer> {
  const root = getUploadRoot();
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new BusinessRuleError('Invalid storage key');
  }
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new NotFoundError('Attachment file not found in storage');
  }
}
