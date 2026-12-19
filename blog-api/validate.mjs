// Request-body validation for POST /api/blog/posts. Returns { post } or { error }.

export const SLUG_RE = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export function isRealDate(s) {
  if (typeof s !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

const nonEmpty = (v) => typeof v === 'string' && v.trim() !== '';

export function validatePost(body) {
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    return { error: 'Body must be a JSON object.' };
  }
  const { title, slug, date, description = '', tags = [], draft, contentMarkdown } = body;

  if (!nonEmpty(title)) return { error: 'title is required and must be a non-empty string.' };
  if (title.length > 300) return { error: 'title must be at most 300 characters.' };
  if (typeof slug !== 'string' || !SLUG_RE.test(slug)) {
    return { error: 'slug must be kebab-case: lowercase letters and digits joined by single hyphens.' };
  }
  if (slug.length > 120) return { error: 'slug must be at most 120 characters.' };
  if (!isRealDate(date)) return { error: 'date must be a real date in YYYY-MM-DD format.' };
  if (typeof description !== 'string') return { error: 'description must be a string.' };
  if (description.length > 1000) return { error: 'description must be at most 1000 characters.' };
  if (!Array.isArray(tags) || !tags.every((t) => typeof t === 'string' && t.trim() !== '')) {
    return { error: 'tags must be an array of non-empty strings.' };
  }
  if (tags.length > 20) return { error: 'tags may hold at most 20 entries.' };
  // Required on purpose: a post is never published because a field was left out.
  if (typeof draft !== 'boolean') return { error: 'draft is required and must be true or false.' };
  if (!nonEmpty(contentMarkdown)) {
    return { error: 'contentMarkdown is required and must be a non-empty string.' };
  }

  return {
    post: {
      title: title.trim(),
      slug,
      date,
      description: description.trim(),
      tags: [...new Set(tags.map((t) => t.trim()))],
      draft,
      contentMarkdown,
    },
  };
}
