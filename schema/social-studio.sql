CREATE TABLE IF NOT EXISTS social_posts (
  id TEXT PRIMARY KEY,
  caption TEXT NOT NULL,
  hashtags TEXT NOT NULL,
  platforms TEXT NOT NULL,
  scheduled_at TEXT,
  media_key TEXT,
  media_name TEXT,
  media_type TEXT,
  revision INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS social_posts_updated ON social_posts (updated_at DESC, id);
CREATE INDEX IF NOT EXISTS social_posts_schedule ON social_posts (scheduled_at);
