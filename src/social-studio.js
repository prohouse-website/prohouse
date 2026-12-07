import { toInstant } from '../public/operations/social/time.js';

const platforms = ['facebook', 'instagram', 'tiktok'];
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const postRoute = new RegExp('^/api/social/posts/(' + uuid + ')(/media)?$');
const headers = {
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Robots-Tag': 'noindex, nofollow',
  'Cross-Origin-Resource-Policy': 'same-origin'
};
const maxMedia = 25 * 1040 * 1024;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function respond(data, status = 200) {
  return Response.json(data, { status, headers });
}

function post(row) {
  return {
    id: row.id, caption: row.caption, hashtags: row.hashtags, platforms: JSON.parse(row.platforms),
    scheduledAt: row.scheduled_at, status: row.scheduled_at ? 'planned' : 'draft',
    revision: row.revision, updatedAt: row.updated_at,
    media: row.media_key ? { name: row.media_name, type: row.media_type } : null
  };
}

async function boundedBody(request, limit) {
  const length = Number(request.headers.get('Content-Length'));
  if (length > limit) throw new RequestError(413, 'The file or request is too large.');
  if (!request.body) throw new RequestError(400, 'Request body is missing.');
  const buffer = new Uint8Array(length > 0 ? length : limit);
  const reader = request.body.getReader();
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      if (size + value.length > buffer.length) throw new RequestError(413, 'The file or request is too large.');
      buffer.set(value, size);
      size += value.length;
    }
  } finally {
    await reader.cancel().catch(() => {});
  }
  return buffer.subarray(0, size);
}

async function fields(request, current) {
  if (request.headers.get('Content-Type') !== 'application/json') {
    throw new RequestError(415, 'Send an application/json request.');
  }
  const bytes = await boundedBody(request, 24 * 1024);
  let data;
  try {
    data = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new RequestError(400, 'Invalid JSON.');
  }
  if (typeof data?.caption !== 'string' || data.caption.length > 5000 ||
      typeof data.hashtags !== 'string' || data.hashtags.length > 1000 ||
      !Array.isArray(data.platforms) || data.platforms.length > platforms.length ||
      data.platforms.some(value => !platforms.includes(value)) ||
      new Set(data.platforms).size !== data.platforms.length ||
      typeof data.schedule !== 'string') {
    throw new RequestError(400, 'Check your caption, hashtags and platform selection.');
  }
  let scheduledAt = null;
  if (data.schedule) {
    if (!data.schedule.startsWith('20')) throw new RequestError(400, 'Choose a Sydney date before 2100.');
    try {
      scheduledAt = toInstant(data.schedule);
    } catch (error) {
      throw new RequestError(400, error.message);
    }
    if (!data.caption.trim() || !data.platforms.length || !current?.media_key) {
      throw new RequestError(400, 'Add a caption, media and at least one platform before planning a post.');
    }
    if (scheduledAt !== current.scheduled_at && Date.parse(scheduledAt) <= Date.now()) {
      throw new RequestError(400, 'Choose a future Sydney time.');
    }
  }
  return [data.caption, data.hashtags, JSON.stringify(data.platforms), scheduledAt];
}

function mediaType(bytes) {
  const ascii = (start, end) => String.fromCharCode(...bytes.subarray(start, end));
  const starts = (...signature) => signature.every((value, index) => bytes[index] === value);
  if (bytes.length >= 16 && ascii(4, 8) === 'ftyp') {
    const brand = ascii(8, 12);
    if (brand === 'qt  ') return 'video/quicktime';
    if (['isom', 'iso2', 'iso5', 'iso6', 'mp41', 'mp42', 'avc1', 'M4V ', 'dash'].includes(brand)) return 'video/mp4';
  }
  if (bytes.length >= 24 && starts(137, 80, 78, 71, 13, 10, 26, 10) && ascii(12, 16) === 'IHDR') return 'image/png';
  if (bytes.length >= 4 && starts(255, 216, 255) && bytes.at(-2) === 255 && bytes.at(-1) === 217) return 'image/jpeg';
  if (bytes.length >= 16 && ascii(0, 4) === 'RIFF' && ascii(8, 12) === 'WEBP') return 'image/webp';
  throw new RequestError(415, 'Choose an MP4, MOV, JPEG, PNG or WebP file.');
}

async function discard(bucket, key) {
  if (!key) return;
  try {
    await bucket.delete(key);
  } catch {
    console.error('Social Studio media cleanup failed', { key });
  }
}

async function change(statement) {
  const row = await statement.first();
  if (!row) {
    throw new RequestError(409, 'This post changed in another session. Refresh and try again.');
  }
  return row;
}

export async function socialStudio(request, env, authorise) {
  const { pathname, origin, searchParams } = new URL(request.url);
  try {
    if (!await authorise()) throw new RequestError(403, 'Sign in with your ProHouse admin account.');
    if (request.method !== 'GET' && request.headers.get('Origin') !== origin) {
      throw new RequestError(403, 'Request origin is invalid.');
    }

    const db = env.SOCIAL_DB;
    const bucket = env.SOCIAL_MEDIA;
    if (!db || !bucket) throw new RequestError(503, 'Social Studio storage is awaiting setup.');
    if (pathname === '/api/social/posts') {
      if (request.method === 'GET') {
        const month = searchParams.get('month');
        if (!month || !/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) {
          throw new RequestError(400, 'Choose a valid calendar month.');
        }
        const [year, monthNumber] = month.split('-').map(Number);
        const nextMonth = new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 7);
        const { results } = await db.prepare(
          'SELECT * FROM social_posts WHERE scheduled_at >= ? AND scheduled_at < ? ORDER BY scheduled_at'
        ).bind(toInstant(month + '-01T00:00'), toInstant(nextMonth + '-01T00:00')).all();
        const offset = Number(searchParams.get('offset') || 0);
        if (!Number.isSafeInteger(offset) || offset < 0 || offset > 100000) {
          throw new RequestError(400, 'Invalid draft page.');
        }
        const library = await db.prepare('SELECT * FROM social_posts ORDER BY updated_at DESC, id LIMIT 26 OFFSET ?')
          .bind(offset).all();
        return respond({ posts: library.results.slice(0, 25).map(post), more: library.results.length > 25, calendar: results.map(post) });
      }
      if (request.method === 'POST') {
        const values = await fields(request);
        const id = crypto.randomUUID();
        const row = await db.prepare(
          'INSERT INTO social_posts (id, caption, hashtags, platforms, scheduled_at, updated_at) VALUES (?, ?, ?, ?, ?, ?) RETURNING *'
        ).bind(id, ...values, new Date().toISOString()).first();
        return respond(post(row), 201);
      }
      throw new RequestError(405, 'Method not allowed.');
    }

    const route = postRoute.exec(pathname);
    if (!route) throw new RequestError(404, 'Route not found.');
    const [, id, media] = route;
    const read = () => db.prepare('SELECT * FROM social_posts WHERE id=?').bind(id).first();
    const row = await read();
    if (!row) throw new RequestError(404, 'Post not found.');

    if (media && request.method === 'GET') {
      const file = row.media_key && await bucket.get(row.media_key);
      if (!file) throw new RequestError(404, 'Media is unavailable.');
      return new Response(file.body, { headers: {
        ...headers, 'Content-Type': row.media_type, 'Content-Length': String(file.size),
        'Content-Disposition': "attachment; filename*=UTF-8''" + encodeURIComponent(row.media_name).replace(/['()*]/g, char => '%' + char.charCodeAt(0).toString(16)),
        'Content-Security-Policy': "default-src 'none'; sandbox"
      } });
    }
    if (!media && request.method === 'GET') return respond(post(row));
    if (!['PUT', 'DELETE'].includes(request.method)) throw new RequestError(405, 'Method not allowed.');
    if (request.headers.get('If-Match') !== '"' + row.revision + '"') {
      throw new RequestError(409, 'This post changed in another session. Refresh and try again.');
    }
    const updated = new Date().toISOString();
    let saved;
    if (!media && request.method === 'PUT') {
      const values = await fields(request, row);
      saved = await change(db.prepare(
        'UPDATE social_posts SET caption=?, hashtags=?, platforms=?, scheduled_at=?, updated_at=?, revision=revision+1 WHERE id=? AND revision=? RETURNING *'
      ).bind(...values, updated, id, row.revision));
    } else if (!media) {
      await change(db.prepare('DELETE FROM social_posts WHERE id=? AND revision=? RETURNING id').bind(id, row.revision));
      await discard(bucket, row.media_key);
      return respond({ deleted: true });
    } else if (request.method === 'DELETE') {
      saved = await change(db.prepare(
        'UPDATE social_posts SET media_key=NULL, media_name=NULL, media_type=NULL, scheduled_at=NULL, updated_at=?, revision=revision+1 WHERE id=? AND revision=? RETURNING *'
      ).bind(updated, id, row.revision));
      await discard(bucket, row.media_key);
    } else {
      const bytes = await boundedBody(request, maxMedia);
      const type = mediaType(bytes);
      const name = (searchParams.get('name') || 'upload').replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(0, 180).toWellFormed();
      const key = id + '/' + crypto.randomUUID();
      await bucket.put(key, bytes, { httpMetadata: { contentType: type } });
      try {
        saved = await change(db.prepare(
          'UPDATE social_posts SET media_key=?, media_name=?, media_type=?, updated_at=?, revision=revision+1 WHERE id=? AND revision=? RETURNING *'
        ).bind(key, name, type, updated, id, row.revision));
      } catch (error) {
        // A conflict confirms the object was not attached. For ambiguous storage errors retain it.
        if (error instanceof RequestError) await discard(bucket, key);
        throw error;
      }
      await discard(bucket, row.media_key);
    }
    return respond(post(saved));
  } catch (error) {
    if (error instanceof RequestError) return respond({ error: error.message }, error.status);
    console.error('Social Studio request failed', { method: request.method, message: error?.message });
    return respond({ error: 'Social Studio could not complete the request. Refresh and try again.' }, 503);
  }
}
