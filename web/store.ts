// Holds the lists, keeps them in this browser, and keeps them in step with the shared
// database. The old page's sync.js, without the old GitHub Pages site and the starter items.
import { BASE_FIBERS, fibersOf, parseWips, parseYarns } from "./model.ts";
import type { Lists, Yarn } from "./model.ts";

export type Sync = "saving" | "saved" | "retrying" | "too-big";
export type State = Lists & {
	phase: "joining" | "unreachable" | "ready";
	sync: Sync;
	fibers: Array<string>;
};
export type Store = {
	/** The same object until something changes. */
	getState: () => State;
	subscribe: (listener: () => void) => () => void;
	/** Joins or pulls, and watches for the browser coming back. Safe to call twice. */
	start: () => void;
	/** Joins again when unreachable, else pulls. */
	retry: () => void;
	/** An immutable edit, stored and then uploaded. Does nothing until the store is ready. */
	update: (change: (lists: Lists) => Lists) => void;
};

// These browsers already hold real data under these names, some of it not uploaded yet.
const KEYS = {
	yarn: "yarnStashV1",
	wip: "yarnWipsV1",
	snapshot: "yarnSyncSnapshotV1",
	yarnBackup: "yarnStashBackupV1",
	wipBackup: "yarnWipsBackupV1",
	fibers: "yarnFibersV1",
};
const BATCH_BYTES = 1_800_000; // the API refuses bodies over 1.9MB
const FIRST_RETRY_MS = 10_000;
const LAST_RETRY_MS = 120_000;

type Kind = "yarn" | "wip";
/** The last state known to be on the server, as each item's id and JSON. */
type Snapshot = Record<Kind, Map<string, string>>;
/** What has to be sent. A null json means the item was deleted. */
type Change = { kind: Kind; id: string; json: string | null };
type Outcome = "idle" | "sent" | "too-big" | "failed";

// Declared here because the tests run in a Worker, which has neither.
type Listens = { addEventListener(type: string, listener: () => void): void };
declare const window: Listens | undefined;
declare const document: (Listens & { hidden: boolean }) | undefined;

const isRecord = (value: unknown): value is object =>
	typeof value === "object" && value !== null && !Array.isArray(value);

/** The stored list, or null when it is missing or damaged. Damage is not a deletion. */
function readList<T>(json: string | null, parse: (list: unknown) => Array<T>): Array<T> | null {
	try {
		const list: unknown = JSON.parse(json ?? "null");
		return Array.isArray(list) && list.every(isRecord) ? parse(list) : null;
	} catch {
		return null;
	}
}

function readSide(
	entries: unknown,
	parse: (list: unknown) => Array<{ id: string }>,
): Map<string, string> {
	if (!isRecord(entries)) {
		throw new Error("Damaged snapshot");
	}
	return new Map(
		Object.values(entries).map((entry) => {
			const item: unknown = JSON.parse(String(entry));
			if (!isRecord(item)) {
				throw new Error("Damaged snapshot");
			}
			const [parsed] = parse([item]);
			return [parsed.id, JSON.stringify(parsed)];
		}),
	);
}

// The old page's items can lack fields the parsers fill in. Reading the snapshot
// through the same parsers keeps an upgrade from looking like an edit.
function readSnapshot(json: string | null): Snapshot | null {
	try {
		const value: unknown = JSON.parse(json ?? "null");
		return isRecord(value) && "yarn" in value && "wip" in value
			? { yarn: readSide(value.yarn, parseYarns), wip: readSide(value.wip, parseWips) }
			: null;
	} catch {
		return null;
	}
}

const snapshotOf = ({ yarns, wips }: Lists): Snapshot => ({
	yarn: new Map(yarns.map((item) => [item.id, JSON.stringify(item)])),
	wip: new Map(wips.map((item) => [item.id, JSON.stringify(item)])),
});

/** `next`, reusing the objects from `before` wherever nothing changed. */
function keep<T extends { id: string }>(next: Array<T>, before: Array<T>): Array<T> {
	const old = new Map(before.map((item) => [item.id, item]));
	const kept = next.map((item) => {
		const was = old.get(item.id);
		return was && JSON.stringify(was) === JSON.stringify(item) ? was : item;
	});
	const same = kept.length === before.length && kept.every((item, i) => item === before[i]);
	return same ? before : kept;
}

/** As many changes as fit in one request. One too big to ever send is left out. */
function nextBatch(changes: Array<Change>): Array<Change> {
	const batch: Array<Change> = [];
	let bytes = 0;
	for (const change of changes) {
		const size = new TextEncoder().encode(change.json ?? JSON.stringify(change.id)).byteLength + 50;
		if (size > BATCH_BYTES) {
			continue;
		}
		if (bytes + size > BATCH_BYTES) {
			break;
		}
		bytes += size;
		batch.push(change);
	}
	return batch;
}

export function createStore(deps: {
	storage: Pick<Storage, "getItem" | "setItem" | "removeItem">;
	fetch: typeof fetch;
	base: string;
}): Store {
	// Taken out of `deps` because a browser's fetch refuses to run as another object's method.
	const { storage, fetch: request, base } = deps;

	const read = (name: string): string | null => {
		try {
			return storage.getItem(name);
		} catch {
			return null;
		}
	};

	/** The fibers to offer: the basic ones, any used before, and any a yarn names. */
	function fibersWith(yarns: Array<Yarn>, known: Array<string>): Array<string> {
		const stored = read(KEYS.fibers);
		let saved: Array<string> = [];
		try {
			const value: unknown = JSON.parse(stored ?? "[]");
			if (Array.isArray(value)) {
				saved = value.filter(
					(fiber: unknown): fiber is string => typeof fiber === "string" && fiber !== "",
				);
			}
		} catch {
			// Not a list. It is written again below.
		}
		const all = [...new Set([...BASE_FIBERS, ...saved, ...known, ...yarns.flatMap(fibersOf)])];
		const json = JSON.stringify(all);
		if (json !== stored) {
			try {
				storage.setItem(KEYS.fibers, json);
			} catch {
				// The list still works for this visit.
			}
		}
		return json === JSON.stringify(known) ? known : all;
	}

	// Read once, before anything is written over them.
	const raw = { yarn: read(KEYS.yarn), wip: read(KEYS.wip) };
	const yarns = readList(raw.yarn, parseYarns);
	const wips = readList(raw.wip, parseWips);
	/** Null until this browser has joined. */
	let snapshot = yarns && wips ? readSnapshot(read(KEYS.snapshot)) : null;
	/** Set when the old lists could not be backed up, so they must not be written over. */
	let frozen = false;

	const lists: Lists = snapshot && yarns && wips ? { yarns, wips } : { yarns: [], wips: [] };
	let state: State = {
		...lists,
		phase: snapshot ? "ready" : "joining",
		sync: pending(lists).length > 0 ? "saving" : "saved",
		fibers: fibersWith(lists.yarns, []),
	};

	const listeners = new Set<() => void>();
	let revision = 0; // goes up on every edit and every accepted upload
	let started = false;
	let joining = false;
	let sending: Promise<Outcome> | null = null;
	let pulling: Promise<void> | null = null;
	let timer: ReturnType<typeof setTimeout> | undefined;
	let delay = FIRST_RETRY_MS;

	function set(patch: Partial<State>): void {
		const next = { ...state, ...patch };
		if (
			next.yarns === state.yarns &&
			next.wips === state.wips &&
			next.fibers === state.fibers &&
			next.phase === state.phase &&
			next.sync === state.sync
		) {
			return;
		}
		state = next;
		for (const listener of listeners) {
			listener();
		}
	}

	function show({ yarns, wips }: Lists, patch: Partial<State>): void {
		const fibers = yarns === state.yarns ? state.fibers : fibersWith(yarns, state.fibers);
		set({ yarns, wips, fibers, ...patch });
	}

	function pending({ yarns, wips }: Lists): Array<Change> {
		if (!snapshot) {
			return [];
		}
		const changes: Array<Change> = [];
		for (const [kind, list] of [
			["yarn", yarns],
			["wip", wips],
		] as const) {
			const known = new Map(snapshot[kind]);
			for (const item of list) {
				const json = JSON.stringify(item);
				if (known.get(item.id) !== json) {
					changes.push({ kind, id: item.id, json });
				}
				known.delete(item.id);
			}
			for (const id of known.keys()) {
				changes.push({ kind, id, json: null });
			}
		}
		return changes;
	}

	// The stored lists and snapshot are read back as a pair, so one tab writes all
	// three together. Otherwise another tab's older list would look like deletions.
	function persist({ yarns, wips }: Lists): void {
		if (!snapshot || frozen) {
			return;
		}
		try {
			storage.setItem(KEYS.yarn, JSON.stringify(yarns));
			storage.setItem(KEYS.wip, JSON.stringify(wips));
			storage.setItem(
				KEYS.snapshot,
				JSON.stringify({
					yarn: Object.fromEntries(snapshot.yarn),
					wip: Object.fromEntries(snapshot.wip),
				}),
			);
		} catch {
			// Storage is full. With no snapshot, the next load takes the server's copy.
			try {
				storage.removeItem(KEYS.snapshot);
			} catch {
				// Storage is unavailable altogether.
			}
		}
	}

	async function api(path: string, body?: object): Promise<Response> {
		const response = await request(base + path, {
			method: body ? "POST" : "GET",
			headers: body ? { "Content-Type": "application/json" } : undefined,
			body: body ? JSON.stringify(body) : undefined,
			cache: "no-store",
			signal: AbortSignal.timeout(15_000),
		});
		if (!response.ok) {
			throw new Error(`HTTP ${response.status}`);
		}
		return response;
	}

	/** Replaces the lists with the server's. */
	async function download(): Promise<() => void> {
		const response = await api("/list");
		const data: unknown = await response.json();
		// Anything else, read as empty lists, would look like every item was deleted.
		if (
			!isRecord(data) ||
			!("yarns" in data && Array.isArray(data.yarns)) ||
			!("wips" in data && Array.isArray(data.wips))
		) {
			throw new Error("Not the lists");
		}
		const { yarns: theirs, wips: theirWips } = data;
		return () => {
			const next = {
				yarns: keep(parseYarns(theirs), state.yarns),
				wips: keep(parseWips(theirWips), state.wips),
			};
			snapshot = snapshotOf(next);
			persist(next);
			show(next, { phase: "ready" });
		};
	}

	function succeeded(): void {
		clearTimeout(timer);
		timer = undefined;
		delay = FIRST_RETRY_MS;
	}

	function failed(): void {
		set({ sync: "retrying" });
		if (timer !== undefined) {
			return;
		}
		timer = setTimeout(() => {
			timer = undefined;
			void pull();
		}, delay);
		delay = Math.min(delay * 2, LAST_RETRY_MS);
	}

	async function send(): Promise<Outcome> {
		let outcome: Outcome = "idle";
		try {
			for (let changes = pending(state); changes.length > 0; changes = pending(state)) {
				const batch = nextBatch(changes);
				if (batch.length === 0) {
					return "too-big";
				}
				const response = await api("/changes", {
					put: batch.flatMap(({ kind, json }) => {
						const item: unknown = json === null ? null : JSON.parse(json);
						return item ? [{ kind, item }] : [];
					}),
					remove: batch.flatMap(({ kind, id, json }) => (json === null ? [{ kind, id }] : [])),
				});
				// A page from something else, such as a Wi-Fi sign-in, is not the API's answer.
				await response.json();
				for (const { kind, id, json } of batch) {
					if (json === null) {
						snapshot?.[kind].delete(id);
					} else {
						snapshot?.[kind].set(id, json);
					}
				}
				revision += 1;
				persist(state);
				outcome = "sent";
			}
			return outcome;
		} catch {
			return "failed";
		}
	}

	// One upload at a time. Edits made meanwhile go in the next round of the loop.
	function flush(): Promise<Outcome> {
		sending ??= send().then((outcome) => {
			sending = null;
			if (outcome === "failed") {
				failed();
			} else if (outcome !== "idle") {
				succeeded();
				set({ sync: outcome === "sent" ? "saved" : "too-big" });
			}
			return outcome;
		});
		return sending;
	}

	async function fetchAndAdopt(): Promise<void> {
		const outcome = await flush();
		if (outcome === "failed" || outcome === "too-big") {
			return;
		}
		const before = revision;
		try {
			const adopt = await download();
			// An edit made meanwhile has its own upload, which reports for itself.
			if (pending(state).length > 0) {
				return;
			}
			if (revision === before) {
				adopt();
			}
			succeeded();
			set({ sync: "saved" });
		} catch {
			failed();
		}
	}

	function pull(): Promise<void> {
		pulling ??= fetchAndAdopt().finally(() => {
			pulling = null;
		});
		return pulling;
	}

	/** Copies the old lists aside, once. */
	function backUp(): boolean {
		try {
			for (const [name, value] of [
				[KEYS.yarnBackup, raw.yarn],
				[KEYS.wipBackup, raw.wip],
			] as const) {
				if (value !== null && storage.getItem(name) === null) {
					storage.setItem(name, value);
				}
			}
			return true;
		} catch {
			return false;
		}
	}

	// First visit in this browser. Safe to run again after a failure at any point.
	async function join(): Promise<void> {
		if (joining) {
			return;
		}
		joining = true;
		set({ phase: "joining" });
		try {
			// With no room for a backup, work from the server and leave storage as it is.
			frozen = !backUp();
			const adopt = await download();
			adopt();
			set({ sync: "saved" });
		} catch {
			set({ phase: "unreachable" });
		} finally {
			joining = false;
		}
	}

	function retry(): void {
		if (state.phase === "unreachable") {
			void join();
		} else if (state.phase === "ready") {
			void pull();
		}
	}

	return {
		getState: () => state,

		subscribe(listener) {
			listeners.add(listener);
			return () => {
				listeners.delete(listener);
			};
		},

		start() {
			if (started) {
				return;
			}
			started = true;
			if (window !== undefined) {
				window.addEventListener("online", retry);
			}
			if (document !== undefined) {
				document.addEventListener("visibilitychange", () => {
					if (!document.hidden) {
						retry();
					}
				});
			}
			void (state.phase === "ready" ? pull() : join());
		},

		retry,

		update(change) {
			if (state.phase !== "ready") {
				return;
			}
			const edited = change({ yarns: state.yarns, wips: state.wips });
			const next = {
				yarns: keep(parseYarns(edited.yarns), state.yarns),
				wips: keep(parseWips(edited.wips), state.wips),
			};
			if (next.yarns === state.yarns && next.wips === state.wips) {
				return;
			}
			revision += 1;
			persist(next);
			const idle = sending ? state.sync : "saved";
			show(next, { sync: pending(next).length > 0 ? "saving" : idle });
			void flush();
		},
	};
}
