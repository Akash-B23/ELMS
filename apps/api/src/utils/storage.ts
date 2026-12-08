import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  GetObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { env } from '../config/env.js';
import { BusinessRuleError, NotFoundError } from './errors.js';

export const MAX_ATTACHMENT_BYTES = 5 * 1024 * 1024; // 5 MB

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/png',
  'image/jpeg',
  'image/webp',
]);

let cachedS3Client: S3Client | null = null;

export function getS3Client(): S3Client {
  if (!cachedS3Client) {
    cachedS3Client = new S3Client({
      region: env.S3_REGION || 'us-east-1',
      endpoint: env.S3_ENDPOINT || undefined,
      forcePathStyle: env.S3_FORCE_PATH_STYLE,
      credentials: {
        accessKeyId: env.S3_ACCESS_KEY_ID,
        secretAccessKey: env.S3_SECRET_ACCESS_KEY,
      },
    });
  }
  return cachedS3Client;
}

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

function assertSafeStorageKey(storageKey: string): void {
  if (!storageKey || storageKey.includes('..') || path.isAbsolute(storageKey)) {
    throw new BusinessRuleError('Invalid storage key');
  }
}

async function putObject(
  storageKey: string,
  buffer: Buffer,
  contentType?: string,
): Promise<void> {
  assertSafeStorageKey(storageKey);

  if (env.STORAGE_DRIVER === 's3') {
    const client = getS3Client();
    await client.send(
      new PutObjectCommand({
        Bucket: env.S3_BUCKET,
        Key: storageKey,
        Body: buffer,
        ContentType: contentType ?? 'application/octet-stream',
        ServerSideEncryption: env.NODE_ENV === 'production' ? 'AES256' : undefined,
      }),
    );
    return;
  }

  const root = getUploadRoot();
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new BusinessRuleError('Invalid storage path');
  }
  await fs.mkdir(path.dirname(fullPath), { recursive: true });
  await fs.writeFile(fullPath, buffer);
}

async function getObject(storageKey: string, notFoundMessage: string): Promise<Buffer> {
  assertSafeStorageKey(storageKey);

  if (env.STORAGE_DRIVER === 's3') {
    const client = getS3Client();
    try {
      const response = await client.send(
        new GetObjectCommand({
          Bucket: env.S3_BUCKET,
          Key: storageKey,
        }),
      );
      if (!response.Body) {
        throw new NotFoundError(notFoundMessage);
      }
      const bytes = await response.Body.transformToByteArray();
      return Buffer.from(bytes);
    } catch (err) {
      if (err instanceof NotFoundError) throw err;
      throw new NotFoundError(notFoundMessage);
    }
  }

  const root = getUploadRoot();
  const fullPath = path.resolve(root, storageKey);
  if (!fullPath.startsWith(root + path.sep)) {
    throw new BusinessRuleError('Invalid storage key');
  }
  try {
    return await fs.readFile(fullPath);
  } catch {
    throw new NotFoundError(notFoundMessage);
  }
}

export async function generatePrivateSignedUrl(
  storageKey: string,
  fileName: string,
  contentType?: string,
  expiresInSeconds = env.S3_SIGNED_URL_TTL_SECONDS,
  s3ClientOverride?: S3Client,
  bucketOverride?: string,
): Promise<{ signedUrl: string; expiresInSeconds: number }> {
  assertSafeStorageKey(storageKey);
  const safeName = sanitizeFileName(fileName);
  const client = s3ClientOverride ?? getS3Client();
  const bucket = bucketOverride ?? env.S3_BUCKET;
  if (!bucket) {
    throw new BusinessRuleError('S3_BUCKET is not configured for signed URLs');
  }

  const command = new GetObjectCommand({
    Bucket: bucket,
    Key: storageKey,
    ResponseContentDisposition: `attachment; filename="${safeName}"`,
    ...(contentType ? { ResponseContentType: contentType } : {}),
  });

  const signedUrl = await getSignedUrl(client, command, { expiresIn: expiresInSeconds });
  return { signedUrl, expiresInSeconds };
}

export async function savePrivateAttachment(
  organizationId: string,
  leaveApplicationId: string,
  originalName: string,
  buffer: Buffer,
  contentType?: string,
): Promise<{ storageKey: string; safeFileName: string }> {
  const safeFileName = sanitizeFileName(originalName);
  const ext = path.extname(safeFileName).toLowerCase() || '.bin';
  const relativeKey = path.posix.join(
    organizationId,
    leaveApplicationId,
    `${randomUUID()}${ext}`,
  );
  await putObject(relativeKey, buffer, contentType);
  return { storageKey: relativeKey, safeFileName };
}

export async function readPrivateAttachment(storageKey: string): Promise<Buffer> {
  return getObject(storageKey, 'Attachment file not found in storage');
}

export async function savePrivateExport(
  organizationId: string,
  exportJobId: string,
  fileName: string,
  buffer: Buffer,
  contentType?: string,
): Promise<{ storageKey: string; safeFileName: string; sizeBytes: number }> {
  const safeFileName = sanitizeFileName(fileName);
  const relativeKey = path.posix.join('exports', organizationId, exportJobId, safeFileName);
  await putObject(relativeKey, buffer, contentType);
  return { storageKey: relativeKey, safeFileName, sizeBytes: buffer.length };
}

export async function readPrivateExport(storageKey: string): Promise<Buffer> {
  return getObject(storageKey, 'Export file not found in storage');
}
