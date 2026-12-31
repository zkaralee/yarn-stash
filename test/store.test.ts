import { applyD1Migrations } from "cloudflare:test";
import { env, exports } from "cloudflare:workers";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { parseWips, parseYarns } from "../web/model.ts";
import type { Lists } from "../web/model.ts";
import { createStore } from "../web/store.ts";
import type { Store } from "../web/store.ts";

const BASE = "https://api.test";
const YARNS = "yarnStashV1";
const WIPS = "yarnWipsV1";
const SNAPSHOT = "yarnSyncSnapshotV1";
const BACKUP = "yarnStashBackupV1";

/** Browser storage, with keys that can be made to refuse writes. */
function memory(initial: Record<string, string> = {}) {
	const data = new Map(Object.entries(initial));
	const full = new Set<string>();
	return {
		data,
		full,
		getItem: (name: string) => data.get(name) ?? null,
		setItem(name: string, value: string) {
			if (full.has(name)) {
				throw new Error("QuotaExceededError");
			}
			data.set(name, value);
		},
		removeItem(name: string) {
			data.delete(name);
		},
	};
}

const refuse = () => {
	throw new Error("SecurityError");
};

type Posted = { put: Array<{ kind: string; item: { id: string; qty?: number } }> };

function browser(storage = memory()) {
	const net = {
		online: true,
		busy: 0,
		posts: [] as Array<Posted>,
		/** Uploads wait for this. */
		gate: Promise.resolve(),
		/** Answers GET /list in the server's place. */
		list: undefined as unknown,
	};
	const fetcher = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
		if (!net.online) {
			throw new TypeError("offline");
		}
		net.busy += 1;
		try {
			const request = new Request(input, init);
			if (request.method === "POST") {
				net.posts.push(await request.clone().json<Posted>());
				await net.gate;
			} else if (net.list !== undefined) {
				return Response.json(net.list);
			}
			return await exports.default.fetch(request);
		} finally {
			net.busy -= 1;
		}
	};
	const store = createStore({ storage, fetch: fetcher, base: BASE });
	return { store, storage, net };
}

type Browser = ReturnType<typeof browser>;

/** Waits until the store has nothing left in flight. */
async function settle({ store, net }: Browser): Promise<void> {
	await scheduler.wait(10);
	await vi.waitFor(
		() => {
			expect(net.busy).toBe(0);
			expect(store.getState().phase).not.toBe("joining");
			expect(store.getState().sync).not.toBe("saving");
		},
		{ interval: 5 },
	);
}

async function open(storage = memory()): Promise<Browser> {
	const opened = browser(storage);
	opened.store.start();
	await settle(opened);
	return opened;
}

async function server(): Promise<Lists> {
	const response = await exports.default.fetch(new Request(`${BASE}/list`));
	return response.json();
}

async function seed(...yarns: Array<object>): Promise<void> {
	const put = yarns.map((item) => ({ kind: "yarn", item }));
	await exports.default.fetch(
		new Request(`${BASE}/changes`, { method: "POST", body: JSON.stringify({ put }) }),
	);
}

const yarn = (id: string, extra: object = {}) =>
	parseYarns([{ id, name: `Yarn ${id}`, ...extra }])[0];
const addYarn = (store: Store, ...added: Array<ReturnType<typeof yarn>>) =>
	store.update((lists) => ({ ...lists, yarns: [...lists.yarns, ...added] }));
const setQty = (store: Store, id: string, qty: number) =>
	store.update((lists) => ({
		...lists,
		yarns: lists.yarns.map((item) => (item.id === id ? { ...item, qty } : item)),
	}));
const removeYarn = (store: Store, id: string) =>
	store.update((lists) => ({ ...lists, yarns: lists.yarns.filter((item) => item.id !== id) }));
const ids = (lists: Lists) => lists.yarns.map((item) => item.id);

/** What a browser that has joined holds: the lists, and the server state it last saw. */
function joined(local: Array<{ id: string }>, known = local) {
	return {
		[YARNS]: JSON.stringify(local),
		[WIPS]: "[]",
		[SNAPSHOT]: JSON.stringify({
			yarn: Object.fromEntries(known.map((item) => [item.id, JSON.stringify(item)])),
			wip: {},
		}),
	};
}

let page: EventTarget;
let document: EventTarget & { hidden: boolean };

beforeAll(() => applyD1Migrations(env.DB, env.TEST_MIGRATIONS));
beforeEach(async () => {
	await env.DB.prepare("DELETE FROM items").run();
	page = new EventTarget();
	document = Object.assign(new EventTarget(), { hidden: false });
	vi.stubGlobal("window", page);
	vi.stubGlobal("document", document);
});
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe("joining", () => {
	it("takes the server's lists and backs up the browser's once", async () => {
		await seed(yarn("server"));
		const old = JSON.stringify([{ id: "local", name: "Local only" }]);
		const first = await open(memory({ [YARNS]: old }));
		expect(first.store.getState()).toMatchObject({ phase: "ready", sync: "saved" });
		expect(ids(first.store.getState())).toEqual(["server"]);
		expect(first.storage.data.get(BACKUP)).toBe(old);
		expect(first.net.posts).toEqual([]);

		first.storage.data.delete(SNAPSHOT);
		await open(first.storage);
		expect(first.storage.data.get(BACKUP)).toBe(old);
	});

	it("leaves storage alone and refuses edits until a retry gets through", async () => {
		await seed(yarn("server"));
		const old = JSON.stringify([{ id: "local", name: "Local only" }]);
		const offline = browser(memory({ [YARNS]: old }));
		offline.net.online = false;
		offline.store.start();
		offline.store.start();
		await settle(offline);
		expect(offline.store.getState().phase).toBe("unreachable");
		addYarn(offline.store, yarn("early"));
		expect(offline.store.getState().yarns).toEqual([]);
		expect(offline.storage.data.get(YARNS)).toBe(old);
		expect(offline.storage.data.has(SNAPSHOT)).toBe(false);

		offline.net.online = true;
		offline.store.retry();
		await settle(offline);
		expect(offline.store.getState().phase).toBe("ready");
		expect(ids(offline.store.getState())).toEqual(["server"]);
	});

	it("does not overwrite lists it has no room to back up", async () => {
		await seed(yarn("server"));
		const old = JSON.stringify([{ id: "local", name: "Local only" }]);
		const storage = memory({ [YARNS]: old });
		storage.full.add(BACKUP);
		const full = await open(storage);
		expect(ids(full.store.getState())).toEqual(["server"]);
		addYarn(full.store, yarn("new"));
		await settle(full);
		expect(ids(await server())).toEqual(["server", "new"]);
		expect(storage.data.get(YARNS)).toBe(old);
		expect(storage.data.has(SNAPSHOT)).toBe(false);
	});

	it("works when every storage call throws", async () => {
		const store = createStore({
			storage: { getItem: refuse, setItem: refuse, removeItem: refuse },
			fetch: (input, init) => exports.default.fetch(new Request(input, init)),
			base: BASE,
		});
		store.start();
		await vi.waitFor(() => expect(store.getState().phase).toBe("ready"), { interval: 5 });
		addYarn(store, yarn("a", { fiber: "Qiviut" }));
		await vi.waitFor(() => expect(store.getState().sync).toBe("saved"), { interval: 5 });
		expect(ids(await server())).toEqual(["a"]);
		expect(store.getState().fibers).toContain("Qiviut");
	});

	it("does not read a reply that isn't the lists as everything deleted", async () => {
		const stored = browser(memory(joined([yarn("a")])));
		stored.net.list = { error: "captive portal" };
		stored.store.start();
		await settle(stored);
		expect(stored.store.getState().sync).toBe("retrying");
		expect(ids(stored.store.getState())).toEqual(["a"]);
	});
});

describe("stored data", () => {
	it("uploads an earlier session's unsent edits on start", async () => {
		await seed(yarn("a", { qty: 1 }));
		const storage = memory(joined([yarn("a", { qty: 2 })], [yarn("a", { qty: 1 })]));
		const reopened = browser(storage);
		expect(reopened.store.getState()).toMatchObject({ phase: "ready", sync: "saving" });
		reopened.store.start();
		await settle(reopened);
		expect((await server()).yarns[0].qty).toBe(2);
		expect(reopened.store.getState().sync).toBe("saved");
	});

	it("sends nothing just because the old page stored fewer fields", async () => {
		await seed(yarn("a", { qty: 7 }));
		const old = { id: "a", name: "Yarn a", qty: 1 };
		const upgraded = await open(memory(joined([old])));
		expect(upgraded.net.posts).toEqual([]);
		expect(upgraded.store.getState().yarns[0].qty).toBe(7);
		expect((await server()).yarns[0].qty).toBe(7);
	});

	it.each([
		["damaged lists", { [YARNS]: "[{" }],
		["lists that are not lists", { [YARNS]: "[null]" }],
		["missing lists", { [YARNS]: undefined, [WIPS]: undefined }],
		["a damaged snapshot", { [SNAPSHOT]: "{" }],
		["a snapshot of the wrong shape", { [SNAPSHOT]: `{"yarn":{"a":"5"},"wip":{}}` }],
	])("takes the server's copy over %s", async (_, damage) => {
		await seed(yarn("a"), yarn("b"));
		const stored: Record<string, string | undefined> = {
			...joined([yarn("a"), yarn("b")]),
			...damage,
		};
		const clean = Object.entries(stored).filter(
			(entry): entry is [string, string] => entry[1] !== undefined,
		);
		const damaged = browser(memory(Object.fromEntries(clean)));
		expect(damaged.store.getState().phase).toBe("joining");
		damaged.store.start();
		await settle(damaged);
		expect(ids(damaged.store.getState())).toEqual(["a", "b"]);
		expect(damaged.net.posts).toEqual([]);
		expect(ids(await server())).toEqual(["a", "b"]);
	});

	it("offers remembered and used fibers, ignoring junk", async () => {
		const opened = await open(memory({ yarnFibersV1: `["Silk",5,null,""]` }));
		const { store, storage } = opened;
		addYarn(store, yarn("a", { comp: "100% yak" }));
		await settle(opened);
		expect(store.getState().fibers).toEqual(expect.arrayContaining(["Wool", "Silk", "Yak"]));
		expect(store.getState().fibers).not.toContain("");
		expect(JSON.parse(storage.data.get("yarnFibersV1") ?? "")).toEqual(store.getState().fibers);
		expect(createStore({ storage, fetch, base: BASE }).getState().fibers).toContain("Yak");
		storage.data.set("yarnFibersV1", "{");
		expect(createStore({ storage, fetch, base: BASE }).getState().fibers).toContain("Wool");
	});
});

describe("syncing", () => {
	it("shows one browser's edits in another, and keeps a delete deleted", async () => {
		const a = await open();
		const b = await open();
		addYarn(a.store, yarn("one"), yarn("two"));
		a.store.update((lists) => ({ ...lists, wips: parseWips([{ id: "w", name: "Hat" }]) }));
		await settle(a);
		b.store.retry();
		await settle(b);
		expect(ids(b.store.getState())).toEqual(["one", "two"]);
		expect(b.store.getState().wips[0].name).toBe("Hat");

		removeYarn(a.store, "one");
		await settle(a);
		document.dispatchEvent(new Event("visibilitychange"));
		await settle(b);
		expect(ids(b.store.getState())).toEqual(["two"]);
		expect(b.net.posts).toEqual([]);
		expect(ids(await server())).toEqual(["two"]);
	});

	it("keeps the same state when a pull brings nothing new", async () => {
		await seed(yarn("a"));
		const opened = await open();
		const before = opened.store.getState();
		const heard = vi.fn();
		const stop = opened.store.subscribe(heard);
		opened.store.retry();
		await settle(opened);
		expect(opened.store.getState()).toBe(before);
		expect(heard).not.toHaveBeenCalled();

		setQty(opened.store, "a", 0);
		expect(opened.store.getState()).toBe(before);
		setQty(opened.store, "a", 3);
		expect(heard).toHaveBeenCalled();
		expect(opened.store.getState().wips).toBe(before.wips);
		stop();
		await settle(opened);
	});

	it("keeps an offline edit and sends it when the browser is back online", async () => {
		const opened = await open();
		opened.net.online = false;
		addYarn(opened.store, yarn("a"));
		await settle(opened);
		expect(opened.store.getState().sync).toBe("retrying");
		expect(opened.storage.data.get(YARNS)).toContain("Yarn a");

		opened.net.online = true;
		page.dispatchEvent(new Event("online"));
		await vi.waitFor(() => expect(opened.store.getState().sync).toBe("saved"), { interval: 5 });
		await settle(opened);
		expect(ids(await server())).toEqual(["a"]);
	});

	it("retries by itself after 10 seconds, doubling to 2 minutes", async () => {
		vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
		let online = false;
		const attempts = vi.fn();
		const store = createStore({
			storage: memory(joined([])),
			fetch: async () => {
				attempts();
				if (!online) {
					throw new TypeError("offline");
				}
				return Response.json({ yarns: [], wips: [] });
			},
			base: BASE,
		});
		store.start();
		await vi.advanceTimersByTimeAsync(0);
		expect(attempts).toHaveBeenCalledTimes(1);
		let made = 1;
		for (const seconds of [10, 20, 40, 80, 120, 120]) {
			await vi.advanceTimersByTimeAsync(seconds * 1000 - 1);
			expect(attempts).toHaveBeenCalledTimes(made);
			await vi.advanceTimersByTimeAsync(1);
			made += 1;
			expect(attempts).toHaveBeenCalledTimes(made);
		}
		online = true;
		await vi.advanceTimersByTimeAsync(120_000);
		expect(store.getState().sync).toBe("saved");
		expect(vi.getTimerCount()).toBe(0);
		online = false;
		store.retry();
		await vi.advanceTimersByTimeAsync(10_000);
		expect(attempts).toHaveBeenCalledTimes(made + 3);
	});

	it("sends an edit made while an upload is in flight", async () => {
		const opened = await open();
		const gate = Promise.withResolvers<void>();
		opened.net.gate = gate.promise;
		addYarn(opened.store, yarn("a", { qty: 1 }));
		await vi.waitFor(() => expect(opened.net.posts).toHaveLength(1), { interval: 5 });
		setQty(opened.store, "a", 2);
		addYarn(opened.store, yarn("b"));
		expect(opened.store.getState().sync).toBe("saving");
		gate.resolve();
		await settle(opened);
		expect(opened.store.getState().sync).toBe("saved");
		expect(opened.net.posts).toHaveLength(2);
		expect((await server()).yarns).toMatchObject([{ id: "a", qty: 2 }, { id: "b" }]);
	});

	it("still uploads when storage is full, and forgets the snapshot", async () => {
		const opened = await open();
		opened.storage.full.add(WIPS);
		addYarn(opened.store, yarn("a"));
		await settle(opened);
		expect(opened.store.getState().sync).toBe("saved");
		expect(ids(await server())).toEqual(["a"]);
		expect(opened.storage.data.has(SNAPSHOT)).toBe(false);
	});

	it("sends everything but an item too big to ever send", async () => {
		const opened = await open();
		addYarn(opened.store, yarn("big", { image: "x".repeat(1_800_000) }), yarn("small"));
		await settle(opened);
		expect(opened.store.getState().sync).toBe("too-big");
		expect(ids(await server())).toEqual(["small"]);
		opened.store.retry();
		await settle(opened);
		expect(ids(opened.store.getState())).toEqual(["big", "small"]);

		removeYarn(opened.store, "big");
		await settle(opened);
		expect(opened.store.getState().sync).toBe("saved");
	});

	it("splits a large upload into several requests", async () => {
		const opened = await open();
		const image = "x".repeat(700_000);
		addYarn(opened.store, ...["a", "b", "c"].map((id) => yarn(id, { image })));
		await settle(opened);
		expect(opened.net.posts.map((post) => post.put.length)).toEqual([2, 1]);
		expect(ids(await server())).toEqual(["a", "b", "c"]);
	});

	it("uploads an item whose id is __proto__ only once", async () => {
		const opened = await open();
		addYarn(opened.store, yarn("__proto__"));
		await settle(opened);
		expect(opened.net.posts).toHaveLength(1);
		expect(opened.store.getState().sync).toBe("saved");
	});
});
