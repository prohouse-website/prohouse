CREATE TABLE IF NOT EXISTS inspect_workspace (id INTEGER PRIMARY KEY CHECK(id=1), revision INTEGER NOT NULL DEFAULT 0, data TEXT, write_token TEXT);
INSERT OR IGNORE INTO inspect_workspace(id,revision) VALUES(1,0);
CREATE TABLE IF NOT EXISTS inspect_challenges (id TEXT PRIMARY KEY, digest TEXT NOT NULL, created INTEGER NOT NULL, expires INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS inspect_sessions (digest TEXT PRIMARY KEY, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS inspect_assets (record_id TEXT NOT NULL, asset_id TEXT NOT NULL, mime TEXT NOT NULL, part INTEGER NOT NULL, data TEXT NOT NULL, PRIMARY KEY(record_id,asset_id,part));
CREATE TABLE IF NOT EXISTS inspect_delivery (record_id TEXT PRIMARY KEY, recipient TEXT NOT NULL, sent_at INTEGER NOT NULL, purge_at INTEGER NOT NULL, purged_at INTEGER, pdf_asset TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS inspect_delivery_expiry ON inspect_delivery(purge_at,purged_at);
CREATE TABLE IF NOT EXISTS inspect_send_lock(record_id TEXT PRIMARY KEY, asset_id TEXT NOT NULL, started INTEGER NOT NULL);
