// Integration tests against a real Postgres.
//   TEST_DATABASE_URL=postgres://localhost:5432/blog_test PGSSL=disable npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import { createPool, migrate } from './db.mjs';
import { createApp } from './server.mjs';

const TOKEN = 'test-token-0123456789abcdef0123456789';
const SITE = 'https://www.qassem.online';

const pool = createPool({ DATABASE_URL: process.env.TEST_DATABASE_URL, PGSSL: 'disable' });
await migrate(pool);
await pool.query('TRUNCATE blog_posts');
// In-memory stand-in for Spaces.
const stored = new Map();
const storage = {
  publicUrl: (k) => `https://cdn.example/${k}`,
  exists: async (k) => stored.has(k),
  putFile: async (k, path, type) => { stored.set(k, { type, bytes: readFileSync(path) }); },
  presignPut: async (k, type) => ({ url: `https://signed.example/${k}?sig=1`, headers: { 'content-type': type, 'x-amz-acl': 'public-read' } }),
  remove: async (k) => { stored.delete(k); },
};
const server = http.createServer(createApp({ pool, token: TOKEN, site: SITE, storage }));
await new Promise((r) => server.listen(0, r));
const base = `http://127.0.0.1:${server.address().port}`;
test.after(async () => { server.close(); await pool.end(); });

const auth = { authorization: `Bearer ${TOKEN}` };
async function call(method, path, { body, headers = auth, raw } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...headers },
    body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined),
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

const sample = {
  title: 'Today in AI: Agents, Models and APIs — 20 December 2026',
  slug: 'ai-agents-models-api-news-2026-12-20',
  date: '2026-12-20',
  description: "The day's AI agents, model and API news, with what actually matters for builders.",
  tags: ['ai', 'agents', 'models', 'api'],
  draft: false,
  contentMarkdown: '## The short version\n\nAgents got **better**.\n\n- one\n- two\n',
};

test('rejects missing and wrong tokens with 401', async () => {
  assert.equal((await call('POST', '/api/blog/posts', { body: sample, headers: {} })).status, 401);
  const r = await call('POST', '/api/blog/posts', { body: sample, headers: { authorization: 'Bearer nope' } });
  assert.equal(r.status, 401);
  assert.equal(r.headers.get('www-authenticate'), 'Bearer');
  assert.equal((await call('GET', `/api/blog/posts/${sample.slug}`, { headers: {} })).status, 401);
  assert.equal((await call('DELETE', `/api/blog/posts/${sample.slug}`, { headers: {} })).status, 401);
});

test('creates with 201, then updates the same slug with 200', async () => {
  const a = await call('POST', '/api/blog/posts', { body: sample });
  assert.equal(a.status, 201);
  assert.deepEqual(a.data, {
    slug: sample.slug, url: `${SITE}/blog/${sample.slug}`, status: 'published',
  });
  const b = await call('POST', '/api/blog/posts', { body: { ...sample, title: 'Updated title' } });
  assert.equal(b.status, 200);
  assert.equal(b.data.status, 'published');
  const { rows } = await pool.query('SELECT count(*)::int AS n, max(title) AS t FROM blog_posts');
  assert.deepEqual(rows[0], { n: 1, t: 'Updated title' });
});

test('validates input with 400 and a message', async () => {
  const bad = [
    [{ ...sample, slug: 'Not_Kebab' }, /slug/],
    [{ ...sample, slug: 'double--hyphen' }, /slug/],
    [{ ...sample, slug: '-lead' }, /slug/],
    [{ ...sample, date: '2026-02-30' }, /date/],
    [{ ...sample, date: '20-12-2026' }, /date/],
    [{ ...sample, title: '   ' }, /title/],
    [{ ...sample, contentMarkdown: '' }, /contentMarkdown/],
    [{ ...sample, tags: 'ai' }, /tags/],
    [{ ...sample, tags: ['ai', 3] }, /tags/],
    [{ ...sample, draft: 'false' }, /draft/],
    [(({ draft, ...r }) => r)(sample), /draft/],
    [[sample], /object/],
  ];
  for (const [body, re] of bad) {
    const r = await call('POST', '/api/blog/posts', { body });
    assert.equal(r.status, 400, JSON.stringify(body).slice(0, 80));
    assert.match(r.data.error, re);
  }
  assert.equal((await call('POST', '/api/blog/posts', { raw: '{not json', headers: { ...auth, 'content-type': 'application/json' } })).status, 400);
  assert.equal((await call('POST', '/api/blog/posts', { raw: 'x', headers: { ...auth, 'content-type': 'text/plain' } })).status, 415);
});

test('a draft is stored but not public; publishing makes it public', async () => {
  const slug = 'a-draft-post';
  const r = await call('POST', '/api/blog/posts', { body: { ...sample, slug, draft: true } });
  assert.equal(r.status, 201);
  assert.equal(r.data.status, 'draft');
  assert.equal((await call('GET', `/blog/${slug}`, { headers: {} })).status, 404);
  const idx = await call('GET', '/blog', { headers: {} });
  assert.doesNotMatch(idx.data, /a-draft-post/);
  const back = await call('GET', `/api/blog/posts/${slug}`);
  assert.equal(back.status, 200);
  assert.equal(back.data.status, 'draft');
  assert.equal(back.data.contentMarkdown, sample.contentMarkdown);
  assert.equal(back.data.date, '2026-12-20');

  assert.equal((await call('POST', '/api/blog/posts', { body: { ...sample, slug, draft: false } })).status, 200);
  const page = await call('GET', `/blog/${slug}`, { headers: {} });
  assert.equal(page.status, 200);
  assert.match(page.data, /<h2 id="the-short-version">.*The short version<\/h2>/);
  assert.match(page.data, /<strong>better<\/strong>/);
});

test('public index, post page and RSS', async () => {
  const idx = await call('GET', '/blog/', { headers: {} });
  assert.equal(idx.status, 200);
  assert.match(idx.data, new RegExp(`href="/blog/${sample.slug}"`));
  const rss = await call('GET', '/blog/rss.xml', { headers: {} });
  assert.equal(rss.status, 200);
  assert.match(rss.headers.get('content-type'), /rss\+xml/);
  assert.match(rss.data, new RegExp(`${SITE}/blog/${sample.slug}`));
  assert.equal((await call('GET', '/blog/no-such-post', { headers: {} })).status, 404);
  assert.equal((await call('GET', '/blog/%E0%A4%A', { headers: {} })).status, 404);
});

test('raw HTML and javascript: links in markdown are neutralised', async () => {
  const slug = 'xss-check';
  await call('POST', '/api/blog/posts', {
    body: { ...sample, slug, contentMarkdown: 'Hi <script>alert(1)</script>\n\n[x](javascript:alert(1))\n\n<img src=x onerror=alert(1)>' },
  });
  const page = await call('GET', `/blog/${slug}`, { headers: {} });
  assert.doesNotMatch(page.data, /<script>alert/);
  assert.doesNotMatch(page.data, /<img src=x/);
  assert.doesNotMatch(page.data, /href="javascript:/);
  await call('DELETE', `/api/blog/posts/${slug}`);
});

test('list, delete and 404 after delete', async () => {
  const list = await call('GET', '/api/blog/posts');
  assert.equal(list.status, 200);
  assert.ok(list.data.posts.some((p) => p.slug === 'a-draft-post'));
  assert.equal(list.data.posts[0].contentMarkdown, undefined);
  const d = await call('DELETE', '/api/blog/posts/a-draft-post');
  assert.deepEqual(d.data, { slug: 'a-draft-post', deleted: true });
  assert.equal((await call('DELETE', '/api/blog/posts/a-draft-post')).status, 404);
  assert.equal((await call('GET', '/api/blog/posts/a-draft-post')).status, 404);
});

test('health', async () => {
  assert.deepEqual((await call('GET', '/api/health', { headers: {} })).data, { ok: true });
});

const PNG = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(64, 1)]);
const MP4 = Buffer.concat([Buffer.from('0000001c66747970', 'hex'), Buffer.from('isom'), Buffer.alloc(64, 2)]);
const upload = (bytes, type, name = 'Cover Photo.png', headers = auth) =>
  call('POST', `/api/blog/media?name=${encodeURIComponent(name)}`, { raw: bytes, headers: { ...headers, 'content-type': type } });

test('media upload: sniffs type, is idempotent, needs auth', async () => {
  assert.equal((await upload(PNG, 'image/png', 'x.png', {})).status, 401);
  const a = await upload(PNG, 'application/octet-stream');
  assert.equal(a.status, 201);
  assert.equal(a.data.type, 'image');
  assert.equal(a.data.contentType, 'image/png');
  assert.match(a.data.key, /^blog\/\d{4}\/\d{2}\/[0-9a-f]{16}-cover-photo\.png$/);
  assert.equal(a.data.url, `https://cdn.example/${a.data.key}`);
  const again = await upload(PNG, 'image/png');
  assert.equal(again.status, 200);
  assert.equal(again.data.key, a.data.key);
  const v = await upload(MP4, 'video/mp4', 'demo.mp4');
  assert.equal(v.status, 201);
  assert.equal(v.data.type, 'video');
  assert.match(v.data.key, /demo\.mp4$/);
  const bad = await upload(Buffer.from('<html><script>alert(1)</script>'), 'image/png', 'evil.png');
  assert.equal(bad.status, 415);
  const del = await call('DELETE', `/api/blog/media/${v.data.key}`);
  assert.deepEqual(del.data, { key: v.data.key, deleted: true });
  assert.equal(stored.has(v.data.key), false);
});

test('media presign for large videos', async () => {
  const r = await call('POST', '/api/blog/media/presign', { body: { filename: 'Launch Film.mp4', contentType: 'video/mp4', size: 300 * 1024 * 1024 } });
  assert.equal(r.status, 200);
  assert.equal(r.data.method, 'PUT');
  assert.match(r.data.uploadUrl, /^https:\/\/signed\.example\/blog\//);
  assert.match(r.data.url, /launch-film\.mp4$/);
  assert.equal(r.data.headers['x-amz-acl'], 'public-read');
  assert.equal((await call('POST', '/api/blog/media/presign', { body: { contentType: 'text/html', size: 10 } })).status, 400);
  assert.equal((await call('POST', '/api/blog/media/presign', { body: { contentType: 'video/mp4', size: 0 } })).status, 400);
});

test('cover image, video cover, embeds and Arabic posts', async () => {
  const img = 'https://cdn.example/blog/2026/12/abc-cover.png';
  const r = await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'with-cover', cover: { type: 'image', url: img, alt: 'A chart', caption: 'Fig 1' },
    contentMarkdown: '## Media\n\n![Diagram](https://cdn.example/d.png "The diagram")\n\n![Clip](https://cdn.example/c.mp4 "A clip")\n\nhttps://www.youtube.com/watch?v=dQw4w9WgXcQ\n\nSee [docs](https://example.com).' } });
  assert.equal(r.status, 201);
  const back = await call('GET', '/api/blog/posts/with-cover');
  assert.deepEqual(back.data.cover, { type: 'image', url: img, alt: 'A chart', caption: 'Fig 1' });
  assert.equal(back.data.lang, 'en');
  const page = (await call('GET', '/blog/with-cover', { headers: {} })).data;
  assert.match(page, new RegExp(`<meta property="og:image" content="${img}"`));
  assert.match(page, /<img src="https:\/\/cdn\.example\/blog\/2026\/12\/abc-cover\.png" alt="A chart" fetchpriority="high"/);
  assert.match(page, /<figcaption>The diagram<\/figcaption>/);
  assert.match(page, /<video controls playsinline preload="metadata" src="https:\/\/cdn\.example\/c\.mp4"/);
  assert.match(page, /youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  assert.match(page, /<h2 id="media">/);
  assert.match(page, /href="https:\/\/example\.com" rel="noopener" target="_blank"/);
  assert.doesNotMatch(page, /<p><figure>/);
  const idx = (await call('GET', '/blog', { headers: {} })).data;
  assert.match(idx, /class="thumb"/);

  await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'video-cover', cover: { type: 'video', url: 'https://youtu.be/dQw4w9WgXcQ' } } });
  const vp = (await call('GET', '/blog/video-cover', { headers: {} })).data;
  assert.match(vp, /i\.ytimg\.com\/vi\/dQw4w9WgXcQ\/hqdefault\.jpg/);
  assert.match(vp, /og:video/);

  await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'arabic-post', lang: 'ar', title: 'الذكاء الاصطناعي اليوم', contentMarkdown: '## الملخص\n\nنص.' } });
  const ap = (await call('GET', '/blog/arabic-post', { headers: {} })).data;
  assert.match(ap, /<html lang="ar" dir="rtl">/);
  assert.match(ap, /<h2 id="الملخص">/);

  for (const cover of [{ type: 'image', url: 'http://insecure.example/x.png' }, { type: 'gif', url: img }, { type: 'image', url: img, poster: img }, 5]) {
    const b = await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'bad-cover', cover } });
    assert.equal(b.status, 400, JSON.stringify(cover));
    assert.match(b.data.error, /cover/);
  }
  assert.equal((await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'bad-lang', lang: 'fr' } })).status, 400);
  // A cover can be removed by sending null.
  await call('POST', '/api/blog/posts', { body: { ...sample, slug: 'with-cover', cover: null } });
  assert.equal((await call('GET', '/api/blog/posts/with-cover')).data.cover, null);
});
