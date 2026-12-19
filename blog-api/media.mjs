// Blog media: images and videos stored in a DigitalOcean Spaces bucket and
// served from its CDN. Uploads are checked by their first bytes, not by the
// Content-Type the caller claims, so only real images and videos are stored.
import { createReadStream } from 'node:fs';
import { randomBytes } from 'node:crypto';

export const TYPES = {
  'image/jpeg': { ext: 'jpg', kind: 'image' },
  'image/png': { ext: 'png', kind: 'image' },
  'image/webp': { ext: 'webp', kind: 'image' },
  'image/gif': { ext: 'gif', kind: 'image' },
  'image/avif': { ext: 'avif', kind: 'image' },
  'video/mp4': { ext: 'mp4', kind: 'video' },
  'video/webm': { ext: 'webm', kind: 'video' },
  'video/quicktime': { ext: 'mov', kind: 'video' },
};

export const MAX_BYTES = { image: 20 * 1024 * 1024, video: 100 * 1024 * 1024 };
export const MAX_PRESIGNED_BYTES = 2 * 1024 * 1024 * 1024; // 2 GiB, for presigned uploads

/** The real type of a file from its first bytes, or null. */
export function sniff(b) {
  const at = (off, s) => b.length >= off + s.length && b.toString('latin1', off, off + s.length) === s;
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  if (at(0, '\x89PNG\r\n\x1a\n')) return 'image/png';
  if (at(0, 'GIF87a') || at(0, 'GIF89a')) return 'image/gif';
  if (at(0, 'RIFF') && at(8, 'WEBP')) return 'image/webp';
  if (at(0, '\x1a\x45\xdf\xa3')) return 'video/webm';
  if (at(4, 'ftyp')) {
    const brand = b.toString('latin1', 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'image/avif';
    if (brand === 'qt  ') return 'video/quicktime';
    return 'video/mp4';
  }
  return null;
}

/** A safe file-name stem from a caller's hint. */
export function stem(name) {
  const s = String(name || '')
    .replace(/\.[a-z0-9]{1,5}$/i, '')
    .normalize('NFKD').replace(/[^\w\s-]/g, '')
    .toLowerCase().trim().replace(/[\s_]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '')
    .slice(0, 60);
  return s || 'file';
}

/** blog/2026/12/<id>-<stem>.<ext>; the id is a content hash when one is given. */
export function mediaKey(name, contentType, id = randomBytes(6).toString('hex'), now = new Date()) {
  const y = now.getUTCFullYear(), m = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `blog/${y}/${m}/${id}-${stem(name)}.${TYPES[contentType].ext}`;
}

/**
 * Spaces storage. Env: SPACES_BUCKET, SPACES_REGION (fra1), SPACES_KEY,
 * SPACES_SECRET, and optional MEDIA_BASE_URL (defaults to the bucket's CDN).
 */
export async function createSpacesStorage(env = process.env) {
  const { S3Client, PutObjectCommand, HeadObjectCommand, DeleteObjectCommand } = await import('@aws-sdk/client-s3');
  const { Upload } = await import('@aws-sdk/lib-storage');
  const { getSignedUrl } = await import('@aws-sdk/s3-request-presigner');
  const region = env.SPACES_REGION || 'fra1';
  const Bucket = env.SPACES_BUCKET;
  const s3 = new S3Client({
    region: 'us-east-1', // Spaces ignores it; the endpoint picks the region
    endpoint: `https://${region}.digitaloceanspaces.com`,
    credentials: { accessKeyId: env.SPACES_KEY, secretAccessKey: env.SPACES_SECRET },
  });
  const base = (env.MEDIA_BASE_URL || `https://${Bucket}.${region}.cdn.digitaloceanspaces.com`).replace(/\/+$/, '');
  const common = (key, contentType) => ({
    Bucket, Key: key, ContentType: contentType, ACL: 'public-read',
    CacheControl: 'public, max-age=31536000, immutable',
  });

  return {
    publicUrl: (key) => `${base}/${key}`,
    async exists(key) {
      try { await s3.send(new HeadObjectCommand({ Bucket, Key: key })); return true; }
      catch (e) { if (e.$metadata?.httpStatusCode === 404) return false; throw e; }
    },
    async putFile(key, path, contentType) {
      await new Upload({ client: s3, params: { ...common(key, contentType), Body: createReadStream(path) } }).done();
    },
    async presignPut(key, contentType, expiresIn) {
      const url = await getSignedUrl(s3, new PutObjectCommand(common(key, contentType)), {
        expiresIn, signableHeaders: new Set(['content-type', 'x-amz-acl', 'cache-control']),
      });
      return {
        url,
        headers: { 'content-type': contentType, 'x-amz-acl': 'public-read', 'cache-control': 'public, max-age=31536000, immutable' },
      };
    },
    async remove(key) { await s3.send(new DeleteObjectCommand({ Bucket, Key: key })); },
  };
}
