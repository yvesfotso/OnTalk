import "server-only";

import {
  DeleteObjectsCommand,
  GetObjectCommand,
  HeadObjectCommand,
  ListObjectsV2Command,
  PutObjectCommand,
  S3Client,
} from "@aws-sdk/client-s3";
import { getSignedUrl } from "@aws-sdk/s3-request-presigner";

import {
  avatarPrefixFor,
  isManagedAvatarKey,
  type AvatarContentType,
} from "@/lib/storage/avatar-rules";

/**
 * S3-compatible object storage (AWS S3, Cloudflare R2, MinIO, …) for profile
 * photos.
 *
 * Browsers upload straight to the bucket with a short-lived presigned PUT, so
 * file bytes never pass through the Next.js server. Credentials are read only
 * here, are never prefixed with NEXT_PUBLIC_, and cannot reach the client.
 *
 * Like the AI tutor, storage is optional: without configuration the app runs
 * normally and avatars fall back to the learner's initial.
 */

const UPLOAD_URL_TTL_SECONDS = 5 * 60;
const READ_URL_TTL_SECONDS = 60 * 60;

interface StorageConfig {
  bucket: string;
  region: string;
  accessKeyId: string;
  secretAccessKey: string;
  endpoint?: string;
  publicBaseUrl?: string;
}

function readConfig(): StorageConfig | null {
  const bucket = process.env.S3_BUCKET;
  const accessKeyId = process.env.S3_ACCESS_KEY_ID;
  const secretAccessKey = process.env.S3_SECRET_ACCESS_KEY;

  if (!bucket || !accessKeyId || !secretAccessKey) return null;

  return {
    bucket,
    accessKeyId,
    secretAccessKey,
    region: process.env.S3_REGION || "auto",
    endpoint: process.env.S3_ENDPOINT || undefined,
    publicBaseUrl: process.env.S3_PUBLIC_URL?.replace(/\/+$/, "") || undefined,
  };
}

export function isStorageConfigured(): boolean {
  return readConfig() !== null;
}

export class StorageNotConfiguredError extends Error {
  constructor() {
    super("Object storage is not configured");
    this.name = "StorageNotConfiguredError";
  }
}

let cached: { client: S3Client; config: StorageConfig } | null = null;

function getStorage() {
  if (cached) return cached;

  const config = readConfig();
  if (!config) throw new StorageNotConfiguredError();

  const client = new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    // Path-style addressing is what most non-AWS providers (MinIO, R2) expect.
    forcePathStyle: Boolean(config.endpoint),
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey,
    },
  });

  cached = { client, config };
  return cached;
}

/**
 * Presigned PUT for exactly one object. Content-Type and Content-Length are
 * part of the signature, so the browser cannot upload a different type or a
 * larger file than the one we validated.
 */
export async function createAvatarUploadUrl(
  key: string,
  contentType: AvatarContentType,
  contentLength: number,
): Promise<string> {
  const { client, config } = getStorage();

  return getSignedUrl(
    client,
    new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      ContentType: contentType,
      ContentLength: contentLength,
    }),
    {
      expiresIn: UPLOAD_URL_TTL_SECONDS,
      // The S3 presigner leaves Content-Type unsigned unless asked.
      signableHeaders: new Set(["content-type"]),
    },
  );
}

/** Size and type of an uploaded object, or null if it does not exist. */
export async function headObject(
  key: string,
): Promise<{ size: number; contentType: string | undefined } | null> {
  const { client, config } = getStorage();

  try {
    const result = await client.send(
      new HeadObjectCommand({ Bucket: config.bucket, Key: key }),
    );
    return { size: result.ContentLength ?? 0, contentType: result.ContentType };
  } catch (error) {
    const status = (error as { $metadata?: { httpStatusCode?: number } })
      .$metadata?.httpStatusCode;
    if (status === 404 || status === 403) return null;
    throw error;
  }
}

/** Removes every avatar object for a user except `keep` (if given). */
export async function deleteUserAvatars(
  userId: string,
  keep?: string,
): Promise<void> {
  const { client, config } = getStorage();

  const listed = await client.send(
    new ListObjectsV2Command({
      Bucket: config.bucket,
      Prefix: avatarPrefixFor(userId),
    }),
  );

  const keys = (listed.Contents ?? [])
    .map((object) => object.Key)
    .filter((key): key is string => Boolean(key) && key !== keep);

  if (keys.length === 0) return;

  await client.send(
    new DeleteObjectsCommand({
      Bucket: config.bucket,
      Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true },
    }),
  );
}

/**
 * Turns a stored `profiles.avatar_url` into something an <img> can load.
 *
 * - Absolute http(s) URLs (e.g. set by an OAuth provider) pass through.
 * - Object keys resolve against S3_PUBLIC_URL when the bucket is public, or
 *   to a one-hour presigned GET for private buckets.
 * - Anything else — or any failure — yields null so the UI shows initials.
 */
export async function resolveAvatarUrl(
  stored: string | null,
): Promise<string | null> {
  if (!stored) return null;
  if (/^https?:\/\//i.test(stored)) return stored;
  if (!isManagedAvatarKey(stored)) return null;

  const config = readConfig();
  if (!config) return null;

  if (config.publicBaseUrl) return `${config.publicBaseUrl}/${stored}`;

  try {
    const { client } = getStorage();
    // Signing from the start of the current hour keeps the URL identical
    // across renders within that hour, so the browser cache still works. The
    // two-hour lifetime guarantees at least one hour of validity.
    const signingDate = new Date();
    signingDate.setUTCMinutes(0, 0, 0);

    return await getSignedUrl(
      client,
      new GetObjectCommand({ Bucket: config.bucket, Key: stored }),
      { expiresIn: READ_URL_TTL_SECONDS * 2, signingDate },
    );
  } catch (error) {
    console.error("[storage] sign avatar url", error);
    return null;
  }
}
