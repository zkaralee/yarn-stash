-- One row per yarn or WIP. `data` is the page's own item JSON, so new fields
-- need no migration. Deleting sets `deleted`; rows are never removed.
CREATE TABLE items (
	position INTEGER PRIMARY KEY AUTOINCREMENT,
	kind TEXT NOT NULL CHECK (kind IN ('yarn', 'wip')),
	id TEXT NOT NULL,
	data TEXT NOT NULL CHECK (json_valid(data)),
	deleted INTEGER NOT NULL DEFAULT 0,
	updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
	UNIQUE (kind, id)
);
