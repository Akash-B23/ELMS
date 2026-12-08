#!/usr/bin/env node
import { createRequire } from 'node:module';

const require = createRequire(new URL('../apps/api/package.json', import.meta.url));
const {
  CreateBucketCommand,
  DeleteObjectCommand,
  GetObjectCommand,
  HeadBucketCommand,
  PutObjectCommand,
  PutPublicAccessBlockCommand,
  S3Client,
} = require('@aws-sdk/client-s3');
const { getSignedUrl } = require('@aws-sdk/s3-request-presigner');

const endpoint = process.env.S3_ENDPOINT || 'http://127.0.0.1:9000';
const bucket = process.env.S3_BUCKET || 'elms-private';
const region = process.env.S3_REGION || 'us-east-1';
const accessKeyId = process.env.S3_ACCESS_KEY_ID || 'elmsminio';
const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY || 'elmsminio123';
const forcePathStyle = (process.env.S3_FORCE_PATH_STYLE ?? 'true') === 'true';
const verifyRoundtrip = process.argv.includes('--verify');

async function main() {
  const client = new S3Client({
    region,
    endpoint,
    forcePathStyle,
    credentials: { accessKeyId, secretAccessKey },
  });

  let exists = false;
  try {
    await client.send(new HeadBucketCommand({ Bucket: bucket }));
    exists = true;
    console.log(`S3 bucket '${bucket}' already exists at ${endpoint}.`);
  } catch {
    exists = false;
  }

  if (!exists) {
    await client.send(new CreateBucketCommand({ Bucket: bucket }));
    console.log(`Created private S3 bucket '${bucket}' at ${endpoint}.`);
  }

  try {
    await client.send(
      new PutPublicAccessBlockCommand({
        Bucket: bucket,
        PublicAccessBlockConfiguration: {
          BlockPublicAcls: true,
          IgnorePublicAcls: true,
          BlockPublicPolicy: true,
          RestrictPublicBuckets: true,
        },
      }),
    );
    console.log(`Applied PublicAccessBlock (private-only) on '${bucket}'.`);
  } catch (err) {
    console.log(
      `Note: PutPublicAccessBlock skipped/unsupported by endpoint (${err?.name || 'notice'}). Ensure bucket remains private.`,
    );
  }

  if (verifyRoundtrip) {
    const key = `_healthcheck/verify-${Date.now()}.txt`;
    const payload = `elms-s3-verification-${new Date().toISOString()}`;
    await client.send(
      new PutObjectCommand({
        Bucket: bucket,
        Key: key,
        Body: Buffer.from(payload, 'utf8'),
        ContentType: 'text/plain',
      }),
    );

    const signedUrl = await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: bucket, Key: key }),
      { expiresIn: 120 },
    );

    const res = await fetch(signedUrl);
    if (!res.ok) {
      throw new Error(`Signed URL fetch failed with HTTP ${res.status}`);
    }
    const downloaded = await res.text();
    if (downloaded !== payload) {
      throw new Error('Downloaded S3 object content mismatch');
    }

    await client.send(new DeleteObjectCommand({ Bucket: bucket, Key: key }));
    console.log('Verified private S3 upload -> 120s presigned GET -> download -> cleanup.');
  }
}

main().catch((err) => {
  console.error('S3 bucket initialization failed:', err);
  process.exit(1);
});
