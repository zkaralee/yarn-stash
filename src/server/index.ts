const MAX_BODY_BYTES = 1_900_000;
const MAX_ID_LENGTH = 200;
// The page puts ids into its HTML, and anyone can send one.
const SAFE_ID = /^[^'"<>&\\]+$/;

// D1 refuses rows over 2MB. The page shrinks photos to well under this.
const MAX_PHOTO_BYTES = 1_500_000;
const PHOTO_PATH = /^\/photos\/([\da-f]{64})$/;

type Kind = "yarn" | "wip";
// Entries are checked by parseChanges, then handed to SQL as JSON.
type Changes = { put: Array<unknown>; remove: Array<unknown>; onlyMissing: boolean };
/** The fields a request may carry, before they are checked. */
type Unchecked = {
	put?: unknown;
	remove?: unknown;
	onlyMissing?: unknown;
	kind?: unknown;
	item?: unknown;
	id?: unknown;
	name?: unknown;
};

// Each statement takes the whole list as one JSON parameter, so the number of
// queries stays the same however many items a request holds.
const INSERT = `
	INSERT INTO items (kind, id, data)
	SELECT value ->> 'kind', value ->> '$.item.id', value -> 'item'
	FROM json_each(?1) WHERE true ORDER BY key
	ON CONFLICT (kind, id)`;
const ADD_MISSING = `${INSERT} DO NOTHING`;
const UPSERT = `${INSERT} DO UPDATE
	SET data = excluded.data, deleted = 0, updated_at = CURRENT_TIMESTAMP
	WHERE data IS NOT excluded.data OR deleted = 1`;
const REMOVE = `
	UPDATE items SET deleted = 1, updated_at = CURRENT_TIMESTAMP
	WHERE deleted = 0 AND (kind, id) IN
		(SELECT value ->> 'kind', value ->> 'id' FROM json_each(?1))`;

export default {
	async fetch(request, env): Promise<Response> {
		const cors = corsHeaders(request.headers.get("Origin"), env);
		if (request.method === "OPTIONS") {
			return new Response(null, { status: 204, headers: cors });
		}

		let response: Response;
		try {
			response = await route(request, env);
		} catch (error) {
			console.error("Request failed:", error instanceof Error ? error.message : "unknown error");
			response = problem(500, "Something went wrong on the server.");
		}
		for (const [name, value] of Object.entries(cors)) {
			response.headers.set(name, value);
		}
		return response;
	},
} satisfies ExportedHandler<Env>;

async function route(request: Request, env: Env): Promise<Response> {
	const { pathname } = new URL(request.url);
	if (request.method === "GET" && pathname === "/list") {
		return list(env.DB);
	}
	if (request.method === "POST" && pathname === "/changes") {
		return change(request, env.DB);
	}
	if (request.method === "POST" && pathname === "/photos") {
		return addPhoto(request, env.DB);
	}
	const photoId = PHOTO_PATH.exec(pathname)?.[1];
	if (request.method === "GET" && photoId) {
		return photo(photoId, env.DB);
	}
	return problem(404, "Not found.");
}

/** The type its first bytes show, since the sender's word can't be trusted. */
function photoType(bytes: Uint8Array): string | null {
	const start = String.fromCharCode(...bytes.subarray(0, 12));
	if (start.startsWith("\u00FF\u00D8\u00FF")) {
		return "image/jpeg";
	}
	if (start.startsWith("\u0089PNG\r\n")) {
		return "image/png";
	}
	return start.startsWith("RIFF") && start.endsWith("WEBP") ? "image/webp" : null;
}

async function addPhoto(request: Request, db: D1Database): Promise<Response> {
	if (Number(request.headers.get("Content-Length")) > MAX_PHOTO_BYTES) {
		return problem(413, "The photo is too large.");
	}
	const data = await request.arrayBuffer();
	if (data.byteLength > MAX_PHOTO_BYTES) {
		return problem(413, "The photo is too large.");
	}
	const type = photoType(new Uint8Array(data));
	if (!type) {
		return problem(415, "A photo must be a JPEG, PNG or WebP picture.");
	}
	const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", data));
	const id = Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join("");
	await db
		.prepare("INSERT INTO photos (id, type, data) VALUES (?1, ?2, ?3) ON CONFLICT (id) DO NOTHING")
		.bind(id, type, data)
		.run();
	return Response.json({ url: `/photos/${id}` });
}

async function photo(id: string, db: D1Database): Promise<Response> {
	const row = await db
		.prepare("SELECT type, data FROM photos WHERE id = ?1")
		.bind(id)
		.first<{ type: string; data: Array<number> }>();
	if (!row) {
		return problem(404, "Not found.");
	}
	return new Response(new Uint8Array(row.data), {
		headers: {
			"Content-Type": row.type,
			// The address is made from the content, so it can never change.
			"Cache-Control": "public, max-age=31536000, immutable",
			"Content-Security-Policy": "default-src 'none'",
			"X-Content-Type-Options": "nosniff",
		},
	});
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
	if (origin !== env.ALLOWED_ORIGIN) {
		return { Vary: "Origin" };
	}
	return {
		Vary: "Origin",
		"Access-Control-Allow-Origin": origin,
		"Access-Control-Allow-Methods": "GET, POST",
		"Access-Control-Allow-Headers": "Content-Type",
		"Access-Control-Max-Age": "86400",
	};
}

async function list(db: D1Database): Promise<Response> {
	const { results } = await db
		.prepare("SELECT kind, data FROM items WHERE deleted = 0 ORDER BY position")
		.all<{ kind: Kind; data: string }>();
	// `data` is already JSON, so join it rather than parse and re-serialize it.
	const join = (kind: Kind) =>
		results
			.filter((row) => row.kind === kind)
			.map((row) => row.data)
			.join(",");
	return new Response(`{"yarns":[${join("yarn")}],"wips":[${join("wip")}]}`, {
		headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
	});
}

function tooLarge(): Response {
	return problem(413, "Request is too large. Send fewer items at a time.");
}

async function change(request: Request, db: D1Database): Promise<Response> {
	if (Number(request.headers.get("Content-Length")) > MAX_BODY_BYTES) {
		return tooLarge();
	}
	const bytes = await request.arrayBuffer();
	if (bytes.byteLength > MAX_BODY_BYTES) {
		return tooLarge();
	}

	let body: unknown;
	try {
		body = JSON.parse(new TextDecoder().decode(bytes));
	} catch {
		return problem(400, "Body must be JSON.");
	}
	const changes = parseChanges(body);
	if (typeof changes === "string") {
		return problem(400, changes);
	}

	// A batch is one transaction: all of it applies or none of it does.
	await db.batch([
		db.prepare(changes.onlyMissing ? ADD_MISSING : UPSERT).bind(JSON.stringify(changes.put)),
		db.prepare(REMOVE).bind(JSON.stringify(changes.remove)),
	]);
	return Response.json({ ok: true });
}

/** Returns the changes, or a message saying what is wrong with the body. */
function parseChanges(body: unknown): Changes | string {
	if (!isObject(body)) {
		return "Body must be a JSON object.";
	}
	const { put = [], remove = [], onlyMissing = false } = body;
	if (!Array.isArray(put) || !Array.isArray(remove)) {
		return "put and remove must be arrays.";
	}
	if (typeof onlyMissing !== "boolean") {
		return "onlyMissing must be true or false.";
	}
	for (const entry of put) {
		if (!isObject(entry) || !isKind(entry.kind)) {
			return 'Every put needs a kind of "yarn" or "wip".';
		}
		if (!isObject(entry.item) || typeof entry.item.name !== "string") {
			return "Every put needs an item object with a text name.";
		}
		if (!isId(entry.item.id)) {
			return `Every item needs a text id of 1 to ${MAX_ID_LENGTH} characters, without quotes, <, >, & or \\.`;
		}
	}
	for (const entry of remove) {
		if (!isObject(entry) || !isKind(entry.kind) || !isId(entry.id)) {
			return `Every remove needs a kind of "yarn" or "wip" and a text id of 1 to ${MAX_ID_LENGTH} characters, without quotes, <, >, & or \\.`;
		}
	}
	return { put, remove, onlyMissing };
}

function isObject(value: unknown): value is Unchecked {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isKind(value: unknown): value is Kind {
	return value === "yarn" || value === "wip";
}

function isId(value: unknown): value is string {
	return typeof value === "string" && value.length <= MAX_ID_LENGTH && SAFE_ID.test(value);
}

function problem(status: number, error: string): Response {
	return Response.json({ error }, { status });
}
