// Public blog pages: /blog, /blog/<slug>, /blog/rss.xml. Styled to match the
// main site (same palette and font stacks as qassem-site/index.html).
import { Marked } from 'marked';

export const esc = (s) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const SAFE_URL = /^(https?:|mailto:|\/|#)/i;
const VIDEO_FILE = /\.(mp4|webm|mov|m4v)(\?.*)?$/i;

/** A YouTube or Vimeo page URL as an embeddable player URL, or null. */
export function embedUrl(href) {
  let u;
  try { u = new URL(href); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const host = u.hostname.replace(/^(www|m)\./, '');
  let id;
  if (host === 'youtu.be') id = u.pathname.slice(1);
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    id = u.pathname === '/watch' ? u.searchParams.get('v') : (/^\/(?:shorts|embed|live)\/([^/]+)/.exec(u.pathname) || [])[1];
  }
  if (id && /^[\w-]{6,20}$/.test(id)) return `https://www.youtube-nocookie.com/embed/${id}`;
  if (host === 'vimeo.com' && /^\/\d+$/.test(u.pathname)) return `https://player.vimeo.com/video${u.pathname}`;
  return null;
}

/** The HTML for one piece of media: an image, a video file, or a YouTube/Vimeo embed. */
export function mediaHtml({ url, alt = '', caption = '', poster, priority = false, kind }) {
  const embed = embedUrl(url);
  let inner;
  if (embed) {
    inner = `<div class="embed"><iframe src="${esc(embed)}" title="${esc(alt || caption || 'Video')}" loading="lazy"
allow="accelerometer; encrypted-media; gyroscope; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`;
  } else if (kind === 'video' || VIDEO_FILE.test(url)) {
    inner = `<video controls playsinline preload="metadata" src="${esc(url)}"${poster ? ` poster="${esc(poster)}"` : ''}${alt ? ` aria-label="${esc(alt)}"` : ''}></video>`;
  } else {
    inner = `<img src="${esc(url)}" alt="${esc(alt)}" ${priority ? 'fetchpriority="high"' : 'loading="lazy"'} decoding="async" />`;
  }
  return `<figure>${inner}${caption ? `<figcaption>${esc(caption)}</figcaption>` : ''}</figure>`;
}

export function headingId(text) {
  return String(text).toLowerCase().normalize('NFKC')
    .replace(/<[^>]*>/g, '').replace(/&[a-z#0-9]+;/g, '')
    .replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-').slice(0, 80);
}

const stripTags = (h) => h.replace(/<[^>]*>/g, '');

// Markdown only: raw HTML is shown as text and unsafe link schemes are dropped,
// so a post body can never inject script into the site.
//   ![alt](image.jpg "caption")      figure with caption
//   ![alt](clip.mp4 "caption")       video player
//   ![alt](https://youtu.be/…)       YouTube / Vimeo embed
//   a YouTube/Vimeo link alone on its line also becomes an embed
function makeMarked() {
  const seen = new Map();
  return new Marked({
    gfm: true,
    renderer: {
      html({ text }) { return esc(text); },
      heading({ tokens, depth }) {
        const inner = this.parser.parseInline(tokens);
        let id = headingId(stripTags(inner)) || `section-${depth}`;
        const n = seen.get(id) || 0; seen.set(id, n + 1);
        if (n) id += `-${n}`;
        return `<h${depth} id="${esc(id)}"><a class="anchor" href="#${esc(id)}" aria-hidden="true">#</a>${inner}</h${depth}>\n`;
      },
      image({ href, title, text }) {
        return mediaHtml({ url: href, alt: text, caption: title || '' });
      },
      link({ href, title, tokens }) {
        const inner = this.parser.parseInline(tokens);
        const ext = /^https?:/i.test(href) && !/^https?:\/\/(www\.)?qassem\.online(\/|$)/i.test(href);
        return `<a href="${esc(href)}"${title ? ` title="${esc(title)}"` : ''}${ext ? ' rel="noopener" target="_blank"' : ''}>${inner}</a>`;
      },
      paragraph({ tokens }) {
        const only = tokens.filter((t) => !(t.type === 'text' && !t.text.trim()));
        if (only.length === 1 && only[0].type === 'image') return this.parser.parseInline(only) + '\n';
        if (only.length === 1 && only[0].type === 'link' && embedUrl(only[0].href)
            && (only[0].text === only[0].href || only[0].text === only[0].raw)) {
          return mediaHtml({ url: only[0].href }) + '\n';
        }
        return `<p>${this.parser.parseInline(tokens)}</p>\n`;
      },
    },
    walkTokens(token) {
      if ((token.type === 'link' || token.type === 'image') && !SAFE_URL.test(token.href.trim())) {
        token.href = '#';
      }
    },
  });
}

export const renderMarkdown = (src) => makeMarked().parse(src);

export function readingMinutes(md) {
  const words = md.replace(/!\[[^\]]*\]\([^)]*\)/g, '').split(/\s+/).filter(Boolean).length;
  return Math.max(1, Math.round(words / 220));
}

const FAVICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E" +
  "%3Crect width='32' height='32' rx='7' fill='%230A0A0B'/%3E" +
  "%3Ccircle cx='16' cy='16' r='6' fill='%234D7CFF'/%3E%3C/svg%3E";

const CSS = `
:root{--bg:#0A0A0B;--bg-2:#101012;--bg-3:#16161A;--ink:#F1EFE9;--ink-soft:#9A978E;--ink-faint:#5E5C56;
--accent:#4D7CFF;--accent-2:#7FA0FF;--line:rgba(241,239,233,.1);
--sans:-apple-system,BlinkMacSystemFont,"Helvetica Neue","Segoe UI",Arial,sans-serif;
--ar:"IBM Plex Sans Arabic","SF Arabic","Noto Sans Arabic",Tahoma,sans-serif;
--mono:ui-monospace,"SF Mono","JetBrains Mono",Menlo,"Cascadia Code",monospace;color-scheme:dark}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--ink);font:17px/1.7 var(--sans)}
:lang(ar){font-family:var(--ar)}
a{color:var(--accent-2)}a:hover{color:var(--ink)}
.wrap{max-width:760px;margin:0 auto;padding:0 22px}
header.top{border-bottom:1px solid var(--line)}
header.top .wrap{display:flex;align-items:center;justify-content:space-between;height:64px;max-width:1040px}
.brand{display:flex;align-items:center;gap:10px;color:var(--ink);text-decoration:none;font:600 17px var(--sans);letter-spacing:-.01em}
.brand i{width:10px;height:10px;border-radius:50%;background:var(--accent);display:block}
nav.top{display:flex;gap:18px}nav.top a{color:var(--ink-soft);text-decoration:none;font:12.5px var(--mono);text-transform:uppercase;letter-spacing:.02em}nav.top a:hover,nav.top a[aria-current]{color:var(--ink)}
main{padding:56px 0 96px}
.eyebrow{font:12px var(--mono);letter-spacing:.08em;text-transform:uppercase;color:var(--ink-faint);margin:0 0 14px}
.eyebrow a{color:inherit;text-decoration:none}.eyebrow a:hover{color:var(--ink)}
h1{font-size:clamp(30px,5vw,44px);line-height:1.15;letter-spacing:-.02em;margin:0 0 16px}
.lede{color:var(--ink-soft);font-size:19px;margin:0 0 20px}
.meta{font:13px var(--mono);color:var(--ink-faint);display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center}
.tag{border:1px solid var(--line);border-radius:999px;padding:2px 10px;color:var(--ink-soft)}
figure{margin:0 0 1.4em}
figure img,figure video{display:block;width:100%;height:auto;border-radius:14px;background:var(--bg-2);border:1px solid var(--line)}
figcaption{font-size:14px;color:var(--ink-faint);margin-top:10px;text-align:center}
.embed{position:relative;aspect-ratio:16/9;border-radius:14px;overflow:hidden;border:1px solid var(--line);background:var(--bg-2)}
.embed iframe{position:absolute;inset:0;width:100%;height:100%;border:0}
.cover{margin:34px 0 0}
.list{list-style:none;padding:0;margin:40px 0 0}
.list li{border-top:1px solid var(--line);padding:28px 0;display:grid;grid-template-columns:1fr 200px;gap:24px;align-items:start}
.list li.noimg{grid-template-columns:1fr}
.list .thumb{display:block;aspect-ratio:16/10;border-radius:12px;overflow:hidden;border:1px solid var(--line);background:var(--bg-2);position:relative}
.list .thumb img{width:100%;height:100%;object-fit:cover;display:block}
.list .thumb .play{position:absolute;inset:auto auto 10px 10px;font:11px var(--mono);background:rgba(10,10,11,.75);padding:3px 8px;border-radius:999px;color:var(--ink)}
.list h2{font-size:22px;line-height:1.3;margin:6px 0 8px;letter-spacing:-.01em}
.list h2 a{color:var(--ink);text-decoration:none}.list h2 a:hover{color:var(--accent-2)}
.list p{margin:0 0 10px;color:var(--ink-soft)}
@media(max-width:640px){.list li{grid-template-columns:1fr}.list .thumb{order:-1}}
.empty{color:var(--ink-soft);margin-top:40px}
article.post{margin-top:40px;border-top:1px solid var(--line);padding-top:34px}
.post h2{font-size:26px;line-height:1.25;margin:2em 0 .6em;letter-spacing:-.01em}
.post h3{font-size:20px;margin:1.8em 0 .5em}
.post :is(h2,h3,h4){position:relative;scroll-margin-top:20px}
.post .anchor{position:absolute;inset-inline-start:-1em;color:var(--ink-faint);text-decoration:none;opacity:0;font-weight:400}
.post :is(h2,h3,h4):hover .anchor{opacity:1}
.post p,.post ul,.post ol,.post blockquote,.post pre,.post table{margin:0 0 1.15em}
.post li{margin:.3em 0}
.post blockquote{border-inline-start:3px solid var(--accent);margin-inline-start:0;padding-block:2px;padding-inline-start:18px;color:var(--ink-soft)}
.post code{font:.88em var(--mono);background:var(--bg-3);border-radius:6px;padding:.12em .4em}
.post pre{background:var(--bg-2);border:1px solid var(--line);border-radius:12px;padding:16px 18px;overflow:auto;direction:ltr;text-align:left}
.post pre code{background:none;padding:0;font-size:14px;line-height:1.6}
.post hr{border:0;border-top:1px solid var(--line);margin:2.2em 0}
.post table{border-collapse:collapse;width:100%;display:block;overflow:auto}
.post th,.post td{border:1px solid var(--line);padding:8px 12px;text-align:start}
.post figure{margin:1.8em 0}
.post>:first-child{margin-top:0}
@media(max-width:760px){.post .anchor{display:none}}
.back{display:inline-block;margin-top:48px;font:13px var(--mono);text-decoration:none}:lang(ar) .back{font:15px var(--ar)}
footer.bot{border-top:1px solid var(--line);color:var(--ink-faint);font:12px var(--mono)}
footer.bot .wrap{padding:28px 22px;max-width:1040px}
`;

const AR_FONT = '<link rel="preconnect" href="https://fonts.googleapis.com" /><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin /><link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans+Arabic:wght@400;500;600;700&display=swap" />';

function page({ site, title, description, path, ogType = 'website', image, video, lang = 'en', body, jsonLd, head = '' }) {
  const url = site + path;
  const img = image || `${site}/og.jpg`;
  return `<!doctype html>
<html lang="${lang}" dir="${lang === 'ar' ? 'rtl' : 'ltr'}">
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
<meta property="og:image" content="${esc(img)}" />
${video ? `<meta property="og:video" content="${esc(video)}" />\n` : ''}<meta name="twitter:card" content="summary_large_image" />
<meta name="twitter:title" content="${esc(title)}" />
<meta name="twitter:description" content="${esc(description)}" />
<meta name="twitter:image" content="${esc(img)}" />
${jsonLd ? `<script type="application/ld+json">${JSON.stringify(jsonLd).replace(/</g, '\\u003c')}</script>` : ''}
${lang === 'ar' ? AR_FONT : ''}${head}
<style>${CSS}</style>
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="/"><i></i>Qassem</a>
<nav class="top" dir="ltr"><a href="/">Home</a><a href="/blog"${path === '/blog' ? ' aria-current="page"' : ''}>Blog</a><a href="/blog/rss.xml">RSS</a></nav>
</div></header>
<main><div class="wrap">
${body}
</div></main>
<footer class="bot"><div class="wrap" dir="ltr">© ${new Date().getUTCFullYear()} Qassem</div></footer>
</body>
</html>
`;
}

export function fmtDate(ymd, lang = 'en') {
  const [y, m, d] = ymd.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).toLocaleDateString(lang === 'ar' ? 'ar-EG' : 'en-GB', {
    day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC',
  });
}

const tagsHtml = (tags) => tags.map((t) => `<span class="tag">${esc(t)}</span>`).join('');

/** The still image that stands for a post: its cover image or video poster. */
export function coverImage(cover) {
  if (!cover) return null;
  if (cover.type === 'image') return cover.url;
  if (cover.poster) return cover.poster;
  const yt = /youtube-nocookie\.com\/embed\/([\w-]+)/.exec(embedUrl(cover.url) || '');
  return yt ? `https://i.ytimg.com/vi/${yt[1]}/hqdefault.jpg` : null;
}

export function renderIndex(site, posts) {
  const items = posts.map((p) => {
    const thumb = coverImage(p.cover);
    const dir = p.lang === 'ar' ? ' dir="rtl" lang="ar"' : '';
    return `<li${thumb ? '' : ' class="noimg"'}>
<div${dir}>
<div class="meta"><time datetime="${p.date}">${fmtDate(p.date, p.lang)}</time><span>${readingMinutes(p.contentMarkdown)} ${p.lang === 'ar' ? 'دقائق قراءة' : 'min read'}</span></div>
<h2><a href="/blog/${p.slug}">${esc(p.title)}</a></h2>
${p.description ? `<p>${esc(p.description)}</p>` : ''}
${p.tags.length ? `<div class="meta">${tagsHtml(p.tags)}</div>` : ''}
</div>
${thumb ? `<a class="thumb" href="/blog/${p.slug}" tabindex="-1" aria-hidden="true"><img src="${esc(thumb)}" alt="" loading="lazy" decoding="async" />${p.cover.type === 'video' ? '<span class="play">▶ Video</span>' : ''}</a>` : ''}
</li>`;
  }).join('\n');
  return page({
    site,
    title: 'Blog — Qassem',
    description: 'Notes on AI agents, models, APIs and building software products.',
    path: '/blog',
    head: posts.some((p) => p.lang === 'ar') ? AR_FONT : '',
    body: `<p class="eyebrow">Blog</p>
<h1>Notes on AI and building</h1>
<p class="lede">AI agents, models and APIs news, and what it means for people who build.</p>
${posts.length ? `<ul class="list">${items}</ul>` : '<p class="empty">No posts yet.</p>'}`,
  });
}

export function renderPost(site, p) {
  const url = `${site}/blog/${p.slug}`;
  const ar = p.lang === 'ar';
  const image = coverImage(p.cover);
  const video = p.cover?.type === 'video' ? (embedUrl(p.cover.url) || p.cover.url) : null;
  const mins = readingMinutes(p.contentMarkdown);
  return page({
    site,
    lang: p.lang,
    title: `${p.title} — Qassem`,
    description: p.description || p.title,
    path: `/blog/${p.slug}`,
    ogType: 'article',
    image,
    video,
    jsonLd: {
      '@context': 'https://schema.org',
      '@type': 'BlogPosting',
      headline: p.title,
      description: p.description || undefined,
      inLanguage: p.lang,
      image: image || undefined,
      video: video ? { '@type': 'VideoObject', name: p.title, contentUrl: video, thumbnailUrl: image || undefined, uploadDate: p.date } : undefined,
      datePublished: p.date,
      dateModified: new Date(p.updatedAt).toISOString(),
      keywords: p.tags.join(', ') || undefined,
      timeRequired: `PT${mins}M`,
      url,
      mainEntityOfPage: url,
      author: { '@type': 'Person', name: 'Qassem', url: site + '/' },
    },
    body: `<p class="eyebrow"><a href="/blog">${ar ? 'المدونة' : 'Blog'}</a></p>
<h1>${esc(p.title)}</h1>
${p.description ? `<p class="lede">${esc(p.description)}</p>` : ''}
<div class="meta"><time datetime="${p.date}">${fmtDate(p.date, p.lang)}</time><span>${ar ? `${mins} دقائق قراءة` : `${mins} min read`}</span>${tagsHtml(p.tags)}</div>
${p.cover ? `<div class="cover">${mediaHtml({ ...p.cover, kind: p.cover.type, priority: true })}</div>` : ''}
<article class="post">
${renderMarkdown(p.contentMarkdown)}
</article>
<a class="back" href="/blog">${ar ? '→ كل المقالات' : '← All posts'}</a>`,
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
    const img = coverImage(p.cover);
    return `<item>
<title>${esc(p.title)}</title>
<link>${site}/blog/${p.slug}</link>
<guid isPermaLink="true">${site}/blog/${p.slug}</guid>
<pubDate>${new Date(Date.UTC(y, m - 1, d, 6)).toUTCString()}</pubDate>
${p.description ? `<description>${esc(p.description)}</description>` : ''}
${img ? `<media:content url="${esc(img)}" medium="image" />` : ''}
${p.tags.map((t) => `<category>${esc(t)}</category>`).join('')}
</item>`;
  }).join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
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
