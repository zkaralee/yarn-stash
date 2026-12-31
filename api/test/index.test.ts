import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { beforeAll, beforeEach, describe, expect, it } from "vite-plus/test";

import worker from "../src/index.ts";

const PAGE = "https://zkaralee.github.io";
const IncomingRequest = Request<unknown, IncomingRequestCfProperties>;

type Options = {
	method?: string;
	body?: unknown;
	key?: string | null;
	origin?: string;
	/** Run the handler with some bindings replaced. */
	bindings?: Partial<Env>;
};

async function call(path: string, options: Options = {}): Promise<Response> {
	const { body, key = "test-key", origin, bindings } = options;
	const headers = new Headers();
	if (key !== null) {
		headers.set("Authorization", `Bearer ${key}`);
	}
	if (origin) {
		headers.set("Origin", origin);
	}
	const request = new IncomingRequest(`https://api.test${path}`, {
		method: options.method ?? (body === undefined ? "GET" : "POST"),
		headers,
		body: typeof body === "string" || body === undefined ? body : JSON.stringify(body),
	});
	return bindings ? worker.fetch(request, { ...env, ...bindings }) : exports.default.fetch(request);
}

type Fields = { qty?: number; comp?: string; image?: string; pastProjects?: Array<string> };
type Item = { id: string; name: string } & Fields;

const yarn = (id: string, extra: Fields = {}) => ({
	kind: "yarn",
	item: { id, name: `Yarn ${id}`, ...extra },
});

async function send(changes: object): Promise<void> {
	const response = await call("/changes", { body: changes });
	expect(await response.json()).toEqual({ ok: true });
}

async function lists(): Promise<{ yarns: Array<Item>; wips: Array<Item> }> {
	const response = await call("/list");
	expect(response.status).toBe(200);
	return response.json();
}

const yarnIds = async () => (await lists()).yarns.map((item) => item.id);

const rows = async () =>
	(await env.DB.prepare("SELECT * FROM items ORDER BY position").all()).results;

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
	await env.DB.prepare("DELETE FROM items").run();
});

describe("auth", () => {
	it.each([
		["no key", null],
		["an empty key", ""],
		["a wrong key", "wrong"],
		["a key that only starts right", "test-ke"],
	])("answers 401 with no detail to %s", async (_, key) => {
		for (const path of ["/list", "/changes", "/nowhere"]) {
			const response = await call(path, { key });
			expect(response.status).toBe(401);
			expect(await response.text()).toBe("");
		}
	});

	it("does not write for a wrong key", async () => {
		await call("/changes", { key: "wrong", body: { put: [yarn("a")] } });
		expect(await rows()).toEqual([]);
	});

	it.each([
		["empty", ""],
		["missing", undefined],
	])("refuses everyone when ACCESS_KEY is %s", async (_, ACCESS_KEY) => {
		for (const key of [null, "", "undefined", "test-key"]) {
			const response = await call("/list", { key, bindings: { ACCESS_KEY } });
			expect(response.status).toBe(401);
		}
	});

	it("answers 404 for unknown routes and methods", async () => {
		expect((await call("/nowhere")).status).toBe(404);
		expect((await call("/changes")).status).toBe(404);
		expect((await call("/list", { method: "DELETE" })).status).toBe(404);
	});
});

const allowed = (response: Response) => response.headers.get("Access-Control-Allow-Origin");

describe("CORS", () => {
	it("answers the preflight without a key", async () => {
		const response = await call("/changes", { method: "OPTIONS", key: null, origin: PAGE });
		expect(response.status).toBe(204);
		expect(allowed(response)).toBe(PAGE);
		expect(response.headers.get("Access-Control-Allow-Headers")).toContain("Authorization");
		expect(response.headers.get("Access-Control-Allow-Methods")).toContain("POST");
	});

	it("allows the page, on errors too", async () => {
		for (const options of [{}, { key: "wrong" }, { body: "not json" }]) {
			const path = "body" in options ? "/changes" : "/list";
			expect(allowed(await call(path, { ...options, origin: PAGE }))).toBe(PAGE);
		}
		expect(allowed(await call("/nowhere", { origin: PAGE }))).toBe(PAGE);
	});

	it("allows the page on a server error", async () => {
		await env.DB.prepare("ALTER TABLE items RENAME TO gone").run();
		try {
			const response = await call("/list", { origin: PAGE });
			expect(response.status).toBe(500);
			expect(allowed(response)).toBe(PAGE);
		} finally {
			await env.DB.prepare("ALTER TABLE gone RENAME TO items").run();
		}
	});

	it.each(["https://evil.example", "http://localhost:8000", "https://zkaralee.github.io.evil.x"])(
		"does not allow %s",
		async (origin) => {
			expect(allowed(await call("/list", { origin }))).toBeNull();
		},
	);

	it("allows localhost only in local dev", async () => {
		const bindings = { ALLOW_LOCALHOST: "yes" } as const;
		const local = "http://localhost:8000";
		expect(allowed(await call("/list", { origin: local, bindings }))).toBe(local);
		const lookalike = "http://localhost.evil.example";
		expect(allowed(await call("/list", { origin: lookalike, bindings }))).toBeNull();
	});
});

describe("validation", () => {
	it.each([
		["text that is not JSON", "{", "JSON"],
		["a JSON array", [], "object"],
		["put that is not an array", { put: {} }, "arrays"],
		["onlyMissing that is not a boolean", { onlyMissing: "yes" }, "onlyMissing"],
		["an unknown kind", { put: [{ kind: "hook", item: { id: "a", name: "n" } }] }, "kind"],
		["an item that is an array", { put: [{ kind: "yarn", item: [] }] }, "name"],
		["an item without a name", { put: [{ kind: "yarn", item: { id: "a" } }] }, "name"],
		["a numeric id", { put: [{ kind: "yarn", item: { id: 5, name: "n" } }] }, "id"],
		["an empty id", { put: [yarn("")] }, "id"],
		["an id over 200 characters", { put: [yarn("a".repeat(201))] }, "id"],
		["a remove without an id", { remove: [{ kind: "yarn" }] }, "id"],
	])("rejects %s", async (_, body, message) => {
		const response = await call("/changes", { body });
		expect(response.status).toBe(400);
		const { error } = await response.json<{ error: string }>();
		expect(error).toContain(message);
	});

	it("writes nothing when any entry is bad", async () => {
		await call("/changes", { body: { put: [yarn("good"), yarn("")] } });
		expect(await rows()).toEqual([]);
	});

	it("accepts an id of exactly 200 characters", async () => {
		await send({ put: [yarn("a".repeat(200))] });
		expect(await yarnIds()).toEqual(["a".repeat(200)]);
	});

	it("answers 413 to a body over 1.9MB and writes nothing", async () => {
		const body = { put: [yarn("big", { image: "x".repeat(1_900_000) })] };
		expect((await call("/changes", { body })).status).toBe(413);
		expect(await rows()).toEqual([]);
	});
});

describe("items", () => {
	it("returns items as they were sent, split by kind", async () => {
		const sent = yarn("a", { qty: 2, comp: '100% wool ✓ "quoted"', pastProjects: ["Hat"] });
		const wip = { kind: "wip", item: { id: "a", name: "Scarf", yarnIds: ["a"] } };
		await send({ put: [sent, wip] });
		expect(await lists()).toEqual({ yarns: [sent.item], wips: [wip.item] });
	});

	it("keeps an item's place when it changes, and appends new ones in order", async () => {
		await send({ put: [yarn("c"), yarn("a")] });
		await send({ put: [yarn("b"), yarn("c", { qty: 9 })] });
		expect(await yarnIds()).toEqual(["c", "a", "b"]);
		expect((await lists()).yarns[0]).toMatchObject({ id: "c", qty: 9 });
	});

	it("applies puts and removes from one request", async () => {
		await send({ put: [yarn("a"), yarn("b")] });
		await send({ put: [yarn("c")], remove: [{ kind: "yarn", id: "a" }] });
		expect(await yarnIds()).toEqual(["b", "c"]);
	});

	it("removes only the named kind", async () => {
		await send({ put: [yarn("a"), { kind: "wip", item: { id: "a", name: "Scarf" } }] });
		await send({ remove: [{ kind: "wip", id: "a" }] });
		expect(await yarnIds()).toEqual(["a"]);
		expect((await lists()).wips).toEqual([]);
	});

	it("keeps a removed item as a tombstone that onlyMissing does not revive", async () => {
		await send({ put: [yarn("a", { qty: 1 }), yarn("b", { qty: 1 })] });
		await send({ remove: [{ kind: "yarn", id: "a" }] });
		await send({
			onlyMissing: true,
			put: [yarn("a", { qty: 5 }), yarn("b", { qty: 5 }), yarn("c")],
		});
		expect((await lists()).yarns).toEqual([
			{ id: "b", name: "Yarn b", qty: 1 },
			{ id: "c", name: "Yarn c" },
		]);
		expect(await rows()).toHaveLength(3);
	});

	it("revives a removed item in its old place on a plain put", async () => {
		await send({ put: [yarn("a"), yarn("b")] });
		await send({ remove: [{ kind: "yarn", id: "a" }] });
		await send({ put: [yarn("a")] });
		expect(await yarnIds()).toEqual(["a", "b"]);
	});

	it("keeps the first of two duplicates under onlyMissing", async () => {
		await send({ onlyMissing: true, put: [yarn("a", { qty: 1 }), yarn("a", { qty: 2 })] });
		expect((await lists()).yarns).toEqual([{ id: "a", name: "Yarn a", qty: 1 }]);
	});

	it.each([false, true])("is unchanged by a repeated request (onlyMissing %s)", async (only) => {
		await send({ put: [yarn("old")] });
		const changes = {
			onlyMissing: only,
			put: [yarn("a"), yarn("b")],
			remove: [{ kind: "yarn", id: "old" }],
		};
		await send(changes);
		await env.DB.prepare("UPDATE items SET updated_at = '2000-01-01 00:00:00'").run();
		const before = await rows();
		await send(changes);
		expect(await rows()).toEqual(before);
	});

	it("takes 500 items in one request", async () => {
		const ids = Array.from({ length: 500 }, (_, i) => `y${i}`);
		await send({ put: ids.map((id) => yarn(id)) });
		expect(await yarnIds()).toEqual(ids);
		await send({ remove: ids.map((id) => ({ kind: "yarn", id })) });
		expect(await yarnIds()).toEqual([]);
	});

	it("stores and returns a 450KB item", async () => {
		const image = `data:image/jpeg;base64,${"A".repeat(450_000)}`;
		await send({ put: [yarn("photo", { image })] });
		expect((await lists()).yarns[0].image).toBe(image);
	});
});
