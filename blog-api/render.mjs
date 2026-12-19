// Public blog pages: /blog, /blog/<slug>, /blog/rss.xml. Styled to match the
// main site (same palette and font stacks as qassem-site/index.html).
import { Marked } from 'marked';

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SAFE_URL = /^(https?:|mailto:|\/|#)/i;

// Markdown only: raw HTML is shown as text and unsafe link schemes are dropped,
// so a post body can never inject script into the site.
const md = new Marked({
  gfm: true,
  renderer: {
    html({ text }) { return esc(text); },
  },
  walkTokens(token) {
    if ((token.type === 'link' || token.type === 'image') && !SAFE_URL.test(token.href.trim())) {
      token.href = '#';
    }
  },
});

export const renderMarkdown = (src) => md.parse(src);

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E" +
  "%3Crect width='32' height='32' rx='7' fill='%230A0A0B'/%3E" +
  "%3Ccircle cx='16' cy='16' r='6' fill='%234D7CFF'/%3E%3C/svg%3E";

const CSS = `
:root{--bg:#0A0A0B;--bg-2:#101012;--bg-3:#16161A;--ink:#F1EFE9;--ink-soft:#9A978E;--ink-faint:#5E5C56;
--accent:#4D7CFF;--accent-2:#7FA0FF;--line:rgba(241,239,233,.1);
--sans:-apple-system,BlinkMacSystemFont,"Helvetica Neue","Segoe UI",Arial,sans-serif;
--mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,"Cascadia Code",monospace;color-scheme:dark}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.7 var(--sans)}
a{color:var(--accent-2)}a:hover{color:var(--ink)}
.wrap{max-width:720px;margin:0 auto;padding:0 22px}
header.top{border-bottom:1px solid var(--line)}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;height:64px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font-weight:600;letter-spacing:-.01em}
.brand i{width:10px;height:10px;border-radius:50%;background:var(--accent);display:block}
nav.top a{color:var(--ink-soft);text-decoration:none;font:13px var(--mono);margin-left:18px}nav.top a:hover{color:var(--ink)}
main{padding:56px 0 96px}
.eyebrow{font:12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-faint);margin:0 0 14px}
h1{font-size:clamp(30px,5vw,42px);line-height:1.15;letter-spacing:-.02em;margin:0 0 16px}
.lede{color:var(--ink-soft);font-size:19px;margin:0 0 20px}
.meta{font:13px var(--mono);color:var(--ink-faint);display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
.tag{border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--ink-soft)}
.list{list-style:none;padding:0;margin:40px 0 0}
.list li{border-top:1px solid var(--line);padding:26px 0}
.list h2{font-size:22px;line-height:1.3;margin:6px 0 8px;letter-spacing:-.01em}
.list h2 a{color:var(--ink);text-decoration:none}.list h2 a:hover{color:var(--accent-2)}
.list p{margin:0 0 10px;color:var(--ink-soft)}
.empty{color:var(--ink-soft);margin-top:40px}
article.post{margin-top:40px;border-top:1px solid var(--line);padding-top:34px}
.post h2{font-size:26px;line-height:1.25;margin:2em 0 .6em;letter-spacing:-.01em}
.post h3{font-size:20px;margin:1.8em 0 .5em}
.post p,.post ul,.post ol,.post blockquote,.post pre,.post table{margin:0 0 1.15em}
.post li{margin:.3em 0}
.post blockquote{border-left:3px solid var(--accent);margin-left:0;padding:2px 0 2px 18px;color:var(--ink-soft)}
.post code{font:.88em var(--mono);background:var(--bg-3);border-radius:6px;padding:.12em .4em}
.post pre{background:var(--bg-2);border:1px solid var(--line);border-radius:12px;padding:16px 18px;overflow:auto}
.post pre code{background:none;padding:0;font-size:14px;line-height:1.6}
.post img{max-width:100%;border-radius:12px}
.post hr{border:0;border-top:1px solid var(--line);margin:2.2em 0}
.post table{border-collapse:collapse;width:100%;display:block;overflow:auto}
.post th,.post td{border:1px solid var(--line);padding:8px 12px;text-align:left}
.back{display:inline-block;margin-top:48px;font:13px var(--mono);text-decoration:none}
footer.bot{border-top:1px solid var(--line);color:var(--ink-faint);font:12px var(--mono)}
footer.bot .wrap{padding:28px 22px}
`;

function page({ site, title, description, path, ogType = 'website', body, jsonLd }) {
  const url = site + path;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}" />
<meta name="theme-color" content="#0A0A0B" />
<meta name="color-scheme" content="dark" />
<link rel="canonical" href="${esc(url)}" />
<link rel="icon" href="${FAVICON}" />
<link rel="alternate" type="application/rss+xml" title="Qassem — Blog" href="${esc(site)}/blog/rss.xml" />
<meta property="og:type" content="${ogType}" />
<meta property="og:site_name" content="Qassem" />
<meta property="og:title" content="${esc(title)}" />
<meta property="og:description" content="${esc(description)}" />
<meta property="og:url" content="${esc(url)}" />
<meta property="og:image" content="${esc(site)}/og.jpg" />
<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(site)}/og.jpg" />
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="/"><i></i>Qassem</a>
<nav class="top"><a href="/">Home</a><a href="/blog">Blog</a><a href="/blog/rss.xml">RSS</a></nav>
</div></header>
<main><div class="wrap">
${body}
</div></main>
<footer class="bot"><div class="wrap">© ${new Date().getUTCFullYear()} Qassem</div></footer>
</body>
</html>
`;
}

export function fmtDate(ymd) {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

const tagsHtml = (tags) => tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');

export function renderIndex(site, posts) {
  const items = posts.map((p) => `<li>
<div class="meta"><time datetime="${p.date}">${fmtDate(p.date)}</time></div>
<h2><a href="/blog/${p.slug}">${esc(p.title)}</a></h2>
${p.description ? `<p>${esc(p.description)}</p>` : ''}
${p.tags.length ? `<div class="meta">${tagsHtml(p.tags)}</div>` : ''}
</li>`).join('\n');
  return page({
    site,
    title: 'Blog — Qassem',
    description: 'Notes on AI agents, models, APIs and building software products.',
    path: '/blog',
    body: `<p class="eyebrow">Blog</p>
<h1>Notes on AI and building</h1>
<p class="lede">AI agents, models and APIs news, and what it means for people who build.</p>
${posts.length ? `<ul class="list">${items}</ul>` : '<p class="empty">No posts yet.</p>'}`,
  });
}

export function renderPost(site, p) {
  const url = `${site}/blog/${p.slug}`;
  return page({
    site,
    title: `${p.title} — Qassem`,
    description: p.description || p.title,
    path: `/blog/${p.slug}`,
    ogType: 'article',
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: p.title,
      description: p.description || undefined,
      datePublished: p.date,
      dateModified: new Date(p.updatedAt).toISOString(),
      keywords: p.tags.join(', ') || undefined,
      url,
      mainEntityOfPage: url,
      author: { '@type': 'Person', name: 'Qassem', url: site + '/' },
    },
    body: `<p class="eyebrow"><a href="/blog" style="color:inherit;text-decoration:none">Blog</a></p>
<h1>${esc(p.title)}</h1>
${p.description ? `<p class="lede">${esc(p.description)}</p>` : ''}
<div class="meta"><time datetime="${p.date}">${fmtDate(p.date)}</time>${tagsHtml(p.tags)}</div>
<article class="post">
${renderMarkdown(p.contentMarkdown)}
</article>
<a class="back" href="/blog">← All posts</a>`,
  });
}

export function renderNotFound(site) {
  return page({
    site,
    title: 'Not found — Qassem',
    description: 'This post does not exist.',
    path: '/blog',
    body: `<h1>Not found</h1><p class="lede">There is no post at this address.</p><a class="back" href="/blog">← All posts</a>`,
  });
}

export function renderRss(site, posts) {
  const items = posts.slice(0, 50).map((p) => {
    const [y, m, d] = p.date.split('-').map(Number);
    return `<item>
<title>${esc(p.title)}</title>
<link>${site}/blog/${p.slug}</link>
<guid isPermaLink="true">${site}/blog/${p.slug}</guid>
<pubDate>${new Date(Date.UTC(y, m - 1, d, 6)).toUTCString()}</pubDate>
${p.description ? `<description>${esc(p.description)}</description>` : ''}
${p.tags.map((t) => `<category>${esc(t)}</category>`).join('')}
</item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom">
<channel>
<title>Qassem — Blog</title>
<link>${site}/blog</link>
<atom:link href="${site}/blog/rss.xml" rel="self" type="application/rss+xml" />
<description>AI agents, models and APIs news, and what it means for builders.</description>
<language>en</language>
${items}
</channel>
</rss>
`;
}
