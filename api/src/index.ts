const MAX_BODY_BYTES = 1_900_000;
const MAX_ID_LENGTH = 200;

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
	if (!(await hasKey(request.headers.get("Authorization"), env.ACCESS_KEY))) {
		return new Response(null, { status: 401 });
	}
	const { pathname } = new URL(request.url);
	if (request.method === "GET" && pathname === "/list") {
		return list(env.DB);
	}
	if (request.method === "POST" && pathname === "/changes") {
		return change(request, env.DB);
	}
	return problem(404, "Not found.");
}

async function hasKey(header: string | null, key: string | undefined): Promise<boolean> {
	if (!key || !header?.startsWith("Bearer ")) {
		return false;
	}
	const encoder = new TextEncoder();
	const [given, expected] = await Promise.all(
		[header.slice("Bearer ".length), key].map((text) =>
			crypto.subtle.digest("SHA-256", encoder.encode(text)),
		),
	);
	return crypto.subtle.timingSafeEqual(given, expected);
}

function corsHeaders(origin: string | null, env: Env): Record<string, string> {
	const local = env.ALLOW_LOCALHOST === "yes" && /^http:\/\/localhost(:\d+)?$/.test(origin ?? "");
	if (origin === null || !(origin === env.ALLOWED_ORIGIN || local)) {
		return { Vary: "Origin" };
	}
	return {
		Vary: "Origin",
		"Access-Control-Allow-Origin": origin,
		"Access-Control-Allow-Methods": "GET, POST",
		"Access-Control-Allow-Headers": "Authorization, Content-Type",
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
			return `Every item needs a text id of 1 to ${MAX_ID_LENGTH} characters.`;
		}
	}
	for (const entry of remove) {
		if (!isObject(entry) || !isKind(entry.kind) || !isId(entry.id)) {
			return `Every remove needs a kind of "yarn" or "wip" and a text id of 1 to ${MAX_ID_LENGTH} characters.`;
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
	return typeof value === "string" && value.length > 0 && value.length <= MAX_ID_LENGTH;
}

function problem(status: number, error: string): Response {
	return Response.json({ error }, { status });
}
