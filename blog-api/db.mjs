// Posts live in Postgres, one row per slug. The slug is the primary key, which
// is what makes POST idempotent: a retry updates the same row.
import pg from 'pg';

// Return DATE columns as the 'YYYY-MM-DD' string they were stored as, never a
// JS Date shifted by the server's time zone.
pg.types.setTypeParser(1082, (v) => v);

export function createPool(env = process.env) {
  const ssl = env.DATABASE_CA_CERT
    ? { ca: env.DATABASE_CA_CERT }
    : env.PGSSL === 'disable' ? false : { rejectUnauthorized: false };
  return new pg.Pool({ connectionString: env.DATABASE_URL, ssl, max: 4 });
}

export async function migrate(pool) {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS blog_posts (
      slug             text PRIMARY KEY,
      title            text NOT NULL,
      date             date NOT NULL,
      description      text NOT NULL DEFAULT '',
      tags             text[] NOT NULL DEFAULT '{}',
      draft            boolean NOT NULL,
      content_markdown text NOT NULL,
      created_at       timestamptz NOT NULL DEFAULT now(),
      updated_at       timestamptz NOT NULL DEFAULT now()
    );
    ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS cover jsonb;
    ALTER TABLE blog_posts ADD COLUMN IF NOT EXISTS lang text NOT NULL DEFAULT 'en';
    CREATE INDEX IF NOT EXISTS blog_posts_published_idx
      ON blog_posts (date DESC, created_at DESC) WHERE NOT draft;
  `);
}

const COLS = `slug, title, date, description, tags, draft, cover, lang,
  content_markdown AS "contentMarkdown", created_at AS "createdAt", updated_at AS "updatedAt"`;

/** Insert or update by slug. Returns { post, created }. */
export async function upsertPost(pool, p) {
  const { rows } = await pool.query(
    `INSERT INTO blog_posts (slug, title, date, description, tags, draft, content_markdown, cover, lang)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
     ON CONFLICT (slug) DO UPDATE SET
       title = EXCLUDED.title, date = EXCLUDED.date, description = EXCLUDED.description,
       tags = EXCLUDED.tags, draft = EXCLUDED.draft,
       content_markdown = EXCLUDED.content_markdown, cover = EXCLUDED.cover,
       lang = EXCLUDED.lang, updated_at = now()
     RETURNING ${COLS}, (xmax = 0) AS created`,
    [p.slug, p.title, p.date, p.description, p.tags, p.draft, p.contentMarkdown,
     p.cover ? JSON.stringify(p.cover) : null, p.lang],
  );
  const { created, ...post } = rows[0];
  return { post, created };
}

export async function getPost(pool, slug) {
  const { rows } = await pool.query(`SELECT ${COLS} FROM blog_posts WHERE slug = $1`, [slug]);
  return rows[0] || null;
}

export async function deletePost(pool, slug) {
  const { rowCount } = await pool.query('DELETE FROM blog_posts WHERE slug = $1', [slug]);
  return rowCount > 0;
}

/** All posts (drafts included) for the API, or published only for the site. */
export async function listPosts(pool, { publishedOnly }) {
  const { rows } = await pool.query(
    `SELECT ${COLS} FROM blog_posts ${publishedOnly ? 'WHERE NOT draft' : ''}
     ORDER BY date DESC, created_at DESC`,
  );
  return rows;
}
