# qassem-site

Portfolio site for Qassem. Self-contained — no dependencies, no external requests.

## Structure

| Path | Role |
|---|---|
| `index.html` | **Source fragment** — the artifact body, no doctype/head |
| `build.sh` | Wraps the fragment into a standalone document |
| `dist/index.html` | **Built output — this is what gets served** |

`dist/` is committed on purpose: App Platform serves it directly with no build
step, so what is deployed is exactly what was built and verified locally.

## Build

```bash
./build.sh                                  # -> dist/index.html
SITE_URL=https://example.com ./build.sh     # set the canonical URL
```

## Deploy

```bash
./build.sh && git add -A && git commit -m "update" && git push
doctl apps create-deployment 0bdd9c58-1840-446e-86d0-e91a2c0cfbb3
```

**Deploys are manual.** This app uses a `git.repo_clone_url` source, which does not
auto-deploy on push — `deploy_on_push` requires the `github:` source type and a
DigitalOcean<->GitHub OAuth link. A `git push` alone changes nothing on the live
site until `create-deployment` is run.

Live: <https://qassem-site-d4esl.ondigitalocean.app>  ·  App ID `0bdd9c58-1840-446e-86d0-e91a2c0cfbb3`

> The canonical URL currently points at `qassem.site`, which is **not registered**.
> Rebuild with `SITE_URL=` set to the real URL before sharing the site publicly.

## Blog API (`blog-api/`)

A small Node service on the same App Platform app. Ingress sends `/api` and
`/blog` to it; everything else is still the static site. Posts are stored in
Postgres (database `qassem_blog`, user `qassem_blog`, on the shared
`db-postgresql-preprod` cluster).

| Route | Auth | What |
|---|---|---|
| `POST /api/blog/posts` | Bearer | Create (201) or update by slug (200). Returns `{slug, url, status}` |
| `GET /api/blog/posts` | Bearer | List every post, drafts included (no bodies) |
| `GET /api/blog/posts/<slug>` | Bearer | Read one post back, drafts included |
| `DELETE /api/blog/posts/<slug>` | Bearer | Remove a post |
| `POST /api/blog/media?name=<file>` | Bearer | Upload an image or video as the raw body (≤20 MiB image, ≤100 MiB video). Returns `{url, key, type, contentType, size, markdown}`; same file twice gives the same URL |
| `POST /api/blog/media/presign` | Bearer | `{filename, contentType, size}` → `{uploadUrl, method, headers, url, key}` for videos over 100 MiB: `PUT` the file to `uploadUrl` with exactly those headers |
| `DELETE /api/blog/media/<key>` | Bearer | Remove an uploaded file |
| `GET /blog`, `/blog/<slug>`, `/blog/rss.xml` | public | Published posts only; drafts 404 |

POST body: `title`, `slug` (kebab-case), `date` (YYYY-MM-DD), `description`,
`tags` (string array), `draft` (boolean, **required**), `contentMarkdown`, and optionally
`lang` (`"en"` default, or `"ar"` for a right-to-left page) and `cover`:

```json
"cover": { "type": "image", "url": "https://…/cover.webp", "alt": "…", "caption": "…" }
"cover": { "type": "video", "url": "https://…/clip.mp4", "poster": "https://…/poster.jpg" }
"cover": { "type": "video", "url": "https://youtu.be/VIDEO_ID" }
```

The cover is shown above the post, as the thumbnail in `/blog`, and as the
`og:image` that LinkedIn and X show. Send `"cover": null` to remove it.

Markdown supports everything GitHub's does (headings get anchor links, tables,
code), plus media:

| Markdown | Renders as |
|---|---|
| `![alt](https://…/image.webp "caption")` | image with a caption |
| `![alt](https://…/clip.mp4 "caption")` | video player (mp4, webm, mov) |
| `![alt](https://youtu.be/ID)` or a YouTube/Vimeo link alone on a line | embedded player |

Bad input returns 400 with `{error}`. Raw HTML in the Markdown is shown as text.
Uploads are checked by their bytes: only real JPEG, PNG, WebP, GIF, AVIF, MP4,
WebM and MOV files are stored (Spaces bucket `qassem-blog-media`, served from
`https://qassem-blog-media.fra1.cdn.digitaloceanspaces.com`).

```bash
cd blog-api && npm test     # needs TEST_DATABASE_URL pointing at a throwaway Postgres
blog-api/deploy.sh          # apply .do/app.yaml with secrets filled in, then deploy
blog-api/deploy.sh --rotate # same, with a new API token
```

The API token is kept in `~/.config/qassem/blog-api-token` and the Spaces key
(scoped to the media bucket) in `~/.config/qassem/spaces.env`, both mode 600. Share it
with Ouriiii through the Secure Vault, never in chat.
