// Qassem.online blog service. Runs as an App Platform service beside the static
// site; ingress sends /api and /blog here and everything else to the static site.
//
//   POST   /api/blog/posts          create or update by slug (201 new, 200 updated)
//   GET    /api/blog/posts          list every post, drafts included
//   GET    /api/blog/posts/<slug>   read one post back, drafts included
//   DELETE /api/blog/posts/<slug>   remove a post
//   POST   /api/blog/media          upload an image or video (raw body), get its URL
//   POST   /api/blog/media/presign  get a signed URL to PUT a large video straight to storage
//   DELETE /api/blog/media/<key>    remove an uploaded file
//   GET    /api/health              liveness
//   GET    /blog, /blog/<slug>, /blog/rss.xml   the public pages (published only)
//
// Every /api/blog route needs  Authorization: Bearer $BLOG_API_TOKEN.
import http from 'node:http';
import { createHash, timingSafeEqual, randomBytes } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { open, unlink } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { TYPES, MAX_BYTES, MAX_PRESIGNED_BYTES, sniff, mediaKey, createSpacesStorage } from './media.mjs';
import { pathToFileURL } from 'node:url';
import { createPool, migrate, upsertPost, getPost, deletePost, listPosts } from './db.mjs';
import { validatePost, SLUG_RE } from './validate.mjs';
import { renderIndex, renderPost, renderNotFound, renderRss } from './render.mjs';

const MAX_BODY = 1024 * 1024; // 1 MiB

const sha = (s) => createHash('sha256').update(s).digest();

function authorized(req, token) {
  if (!token) return false;
  const m = /^Bearer\s+(.+)$/i.exec(req.headers.authorization || '');
  return !!m && timingSafeEqual(sha(m[1].trim()), sha(token));
}

function send(res, status, body, headers = {}) {
  res.writeHead(status, { 'x-content-type-options': 'nosniff', ...headers });
  res.end(res.req.method === 'HEAD' ? undefined : body);
}

const json = (res, status, obj, headers = {}) =>
  send(res, status, JSON.stringify(obj), {
    'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers,
  });

const html = (res, status, body, cache) =>
  send(res, status, body, {
    'content-type': 'text/html; charset=utf-8',
    'cache-control': cache ? 'public, max-age=60, s-maxage=60' : 'no-store',
  });

class HttpError extends Error {
  constructor(status, message) { super(message); this.status = status; }
}

function readJson(req) {
  return new Promise((resolve, reject) => {
    if (!/^application\/json\b/i.test(req.headers['content-type'] || '')) {
      return reject(new HttpError(415, 'Content-Type must be application/json.'));
    }
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Body is larger than 1 MiB.')); req.destroy(); }
      else chunks.push(c);
    });
    req.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8'))); }
      catch { reject(new HttpError(400, 'Body is not valid JSON.')); }
    });
    req.on('error', reject);
  });
}

const decode = (s) => { try { return decodeURIComponent(s); } catch { return ''; } };

/** Stream the request body to a temp file, hashing it and capping its size. */
async function receiveFile(req, max) {
  const len = Number(req.headers['content-length']);
  if (len > max) throw new HttpError(413, `File is larger than ${max / 1048576} MiB. Use /api/blog/media/presign for large videos.`);
  const path = join(tmpdir(), `upload-${randomBytes(8).toString('hex')}`);
  const hash = createHash('sha256');
  let size = 0;
  const meter = new Transform({
    transform(chunk, _e, cb) {
      size += chunk.length;
      if (size > max) return cb(new HttpError(413, `File is larger than ${max / 1048576} MiB. Use /api/blog/media/presign for large videos.`));
      hash.update(chunk); cb(null, chunk);
    },
  });
  try { await pipeline(req, meter, createWriteStream(path)); }
  catch (e) { await unlink(path).catch(() => {}); throw e; }
  const fh = await open(path, 'r');
  const head = Buffer.alloc(16);
  await fh.read(head, 0, 16, 0); await fh.close();
  return { path, size, head, sha: hash.digest('hex') };
}

const MEDIA_HELP = 'Only JPEG, PNG, WebP, GIF and AVIF images and MP4, WebM and MOV videos are accepted.';

const status = (p) => (p.draft ? 'draft' : 'published');

export function createApp({ pool, token, site, storage = null }) {
  const postUrl = (slug) => `${site}/blog/${slug}`;
  const apiPost = (p) => ({ ...p, url: postUrl(p.slug), status: status(p) });

  async function api(req, res, rest) {
    if (!authorized(req, token)) {
      return json(res, 401, { error: 'Missing or invalid bearer token.' }, { 'www-authenticate': 'Bearer' });
    }
    const m = req.method;

    if (rest === '') {
      if (m === 'POST') {
        const { post, error } = validatePost(await readJson(req));
        if (error) return json(res, 400, { error });
        const { post: saved, created } = await upsertPost(pool, post);
        return json(res, created ? 201 : 200, {
          slug: saved.slug, url: postUrl(saved.slug), status: status(saved),
        });
      }
      if (m === 'GET' || m === 'HEAD') {
        const posts = await listPosts(pool, { publishedOnly: false });
        return json(res, 200, {
          posts: posts.map(({ contentMarkdown, ...p }) => ({ ...p, url: postUrl(p.slug), status: status(p) })),
        });
      }
      return json(res, 405, { error: 'Method not allowed.' }, { allow: 'GET, POST' });
    }

    const slug = decode(rest.slice(1));
    if (!SLUG_RE.test(slug)) return json(res, 404, { error: 'Post not found.' });

    if (m === 'GET' || m === 'HEAD') {
      const p = await getPost(pool, slug);
      return p ? json(res, 200, apiPost(p)) : json(res, 404, { error: 'Post not found.' });
    }
    if (m === 'DELETE') {
      return (await deletePost(pool, slug))
        ? json(res, 200, { slug, deleted: true })
        : json(res, 404, { error: 'Post not found.' });
    }
    return json(res, 405, { error: 'Method not allowed.' }, { allow: 'GET, DELETE' });
  }

  async function media(req, res, rest) {
    if (!authorized(req, token)) {
      return json(res, 401, { error: 'Missing or invalid bearer token.' }, { 'www-authenticate': 'Bearer' });
    }
    if (!storage) return json(res, 503, { error: 'Media storage is not configured.' });
    const m = req.method;
    const name = new URL(req.url, 'http://x').searchParams.get('name') || '';

    if (rest === '' && m === 'POST') {
      const f = await receiveFile(req, MAX_BYTES.video);
      try {
        const contentType = sniff(f.head);
        if (!contentType) return json(res, 415, { error: `Not a recognised image or video. ${MEDIA_HELP}` });
        const { kind } = TYPES[contentType];
        if (f.size === 0) return json(res, 400, { error: 'The file is empty.' });
        if (f.size > MAX_BYTES[kind]) {
          return json(res, 413, { error: `${kind === 'image' ? 'Images' : 'Videos'} may be at most ${MAX_BYTES[kind] / 1048576} MiB.` });
        }
        // The content hash is part of the key, so uploading the same file twice is a no-op.
        const key = mediaKey(name, contentType, f.sha.slice(0, 16));
        const existed = await storage.exists(key);
        if (!existed) await storage.putFile(key, f.path, contentType);
        const url = storage.publicUrl(key);
        return json(res, existed ? 200 : 201, {
          url, key, type: kind, contentType, size: f.size,
          markdown: `![](${url})`,
        });
      } finally { await unlink(f.path).catch(() => {}); }
    }

    if (rest === '/presign' && m === 'POST') {
      const { filename = '', contentType, size } = await readJson(req);
      if (!TYPES[contentType]) return json(res, 400, { error: `contentType is not supported. ${MEDIA_HELP}` });
      if (!Number.isInteger(size) || size <= 0 || size > MAX_PRESIGNED_BYTES) {
        return json(res, 400, { error: `size must be the file size in bytes, at most ${MAX_PRESIGNED_BYTES / 1073741824} GiB.` });
      }
      if (typeof filename !== 'string') return json(res, 400, { error: 'filename must be a string.' });
      const key = mediaKey(filename, contentType);
      const expiresIn = 900;
      const { url: uploadUrl, headers } = await storage.presignPut(key, contentType, expiresIn);
      return json(res, 200, {
        uploadUrl, method: 'PUT', headers, expiresIn,
        url: storage.publicUrl(key), key, type: TYPES[contentType].kind, contentType,
      });
    }

    if (rest.startsWith('/') && m === 'DELETE') {
      const key = decode(rest.slice(1));
      if (!/^blog\/\d{4}\/\d{2}\/[a-z0-9-]+\.[a-z0-9]{2,5}$/.test(key)) return json(res, 404, { error: 'Media not found.' });
      await storage.remove(key);
      return json(res, 200, { key, deleted: true });
    }
    return json(res, 405, { error: 'Method not allowed.' });
  }

  async function blog(req, res, rest) {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return send(res, 405, 'Method not allowed', { allow: 'GET, HEAD' });
    }
    rest = rest.replace(/\/+$/, '');
    if (rest === '') return html(res, 200, renderIndex(site, await listPosts(pool, { publishedOnly: true })), true);
    if (rest === '/rss.xml') {
      return send(res, 200, renderRss(site, await listPosts(pool, { publishedOnly: true })), {
        'content-type': 'application/rss+xml; charset=utf-8', 'cache-control': 'public, max-age=300',
      });
    }
    const slug = decode(rest.slice(1));
    const p = SLUG_RE.test(slug) ? await getPost(pool, slug) : null;
    if (!p || p.draft) return html(res, 404, renderNotFound(site), false);
    return html(res, 200, renderPost(site, p), true);
  }

  return async function handle(req, res) {
    const path = new URL(req.url, 'http://x').pathname;
    try {
      if (path === '/api/health') return json(res, 200, { ok: true });
      if (path === '/api/blog/posts' || path.startsWith('/api/blog/posts/')) {
        return await api(req, res, path.slice('/api/blog/posts'.length));
      }
      if (path === '/api/blog/media' || path.startsWith('/api/blog/media/')) {
        return await media(req, res, path.slice('/api/blog/media'.length));
      }
      if (path === '/blog' || path.startsWith('/blog/')) return await blog(req, res, path.slice('/blog'.length));
      return json(res, 404, { error: 'Not found.' });
    } catch (err) {
      if (err instanceof HttpError) return json(res, err.status, { error: err.message });
      console.error(err);
      return json(res, 500, { error: 'Internal error.' });
    }
  };
}

async function main() {
  const token = process.env.BLOG_API_TOKEN;
  if (!token || token.length < 32) {
    console.error('BLOG_API_TOKEN must be set to a secret of at least 32 characters.');
    process.exit(1);
  }
  const site = (process.env.SITE_URL || 'https://www.qassem.online').replace(/\/+$/, '');
  const pool = createPool();
  await migrate(pool);
  const port = Number(process.env.PORT || 8080);
  const storage = process.env.SPACES_BUCKET ? await createSpacesStorage() : null;
  if (!storage) console.warn('SPACES_BUCKET is not set: media uploads are off.');
  http.createServer(createApp({ pool, token, site, storage })).listen(port, () => {
    console.log(`blog api listening on :${port}  site=${site}`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
