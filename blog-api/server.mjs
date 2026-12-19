// Qassem.online blog service. Runs as an App Platform service beside the static
// site; ingress sends /api and /blog here and everything else to the static site.
//
//   POST   /api/blog/posts          create or update by slug (201 new, 200 updated)
//   GET    /api/blog/posts          list every post, drafts included
//   GET    /api/blog/posts/<slug>   read one post back, drafts included
//   DELETE /api/blog/posts/<slug>   remove a post
//   GET    /api/health              liveness
//   GET    /blog, /blog/<slug>, /blog/rss.xml   the public pages (published only)
//
// Every /api/blog route needs  Authorization: Bearer $BLOG_API_TOKEN.
import http from 'node:http';
import { createHash, timingSafeEqual } from 'node:crypto';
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

const status = (p) => (p.draft ? 'draft' : 'published');

export function createApp({ pool, token, site }) {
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
  http.createServer(createApp({ pool, token, site })).listen(port, () => {
    console.log(`blog api listening on :${port}  site=${site}`);
  });
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) main();
