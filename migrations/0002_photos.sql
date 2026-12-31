-- Photos of yarn. The id is the SHA-256 of the bytes, so the same photo is stored once.
-- Rows are never removed: an undo or a restored yarn may still need its photo.
CREATE TABLE photos (
	id TEXT PRIMARY KEY,
	type TEXT NOT NULL,
	data BLOB NOT NULL,
	created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
