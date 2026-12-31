// Keeps the page's yarns and WIPs in a shared database. See docs/cloudflare.md.
// Loaded before the page's main script, and uses its `stash`, `wips` and `render`.
(() => {
	const HOME = "https://yarn-stash.jl147.workers.dev";

	// The Worker serves this page along with its API. The old site on GitHub Pages only
	// uploads its lists to the Worker once, then sends people to HOME.
	const isOldSite = location.hostname.endsWith(".github.io");
	const base = isOldSite ? HOME : location.origin;
	if (!base.startsWith("http")) return;

	const STORE = {
		key: "yarnSyncKeyV1",
		snapshot: "yarnSyncSnapshotV1", // index.html reads this name too
		yarn: "yarnStashV1",
		wip: "yarnWipsV1",
		yarnBackup: "yarnStashBackupV1",
		wipBackup: "yarnWipsBackupV1",
		moved: "yarnMovedV1", // set on the old site once its lists are uploaded
	};
	const BATCH_BYTES = 1_800_000; // the API refuses bodies over 1.9MB
	const SAVED = "Saved online";
	const NOT_SAVED = "Not saved online yet. It will retry.";
	const DEAD_LINK = "This link no longer works. Ask for a new one.";

	// The private link is https://.../#key=...  The hash stays put so a bookmark keeps working.
	const hash = new URLSearchParams(location.hash.slice(1));
	if (hash.get("key")) {
		try {
			localStorage.setItem(STORE.key, hash.get("key"));
		} catch {}
	}
	const key = hash.get("key") || localStorage.getItem(STORE.key);
	if (!key) return;
	const moving = hash.get("move") === "1";
	const goHome = () => location.replace(HOME + "/#key=" + encodeURIComponent(key));
	if (isOldSite && !moving) {
		// Lists that were never uploaded are still only here, so stay until they are.
		if (localStorage.getItem(STORE.moved)) goHome();
		return;
	}
	addEventListener("hashchange", () => {
		if (new URLSearchParams(location.hash.slice(1)).get("key")) location.reload();
	});

	// The last state known to be on the server: { yarn: {id: json}, wip: {id: json} }.
	// Whatever differs from it in the page's lists still has to be sent.
	let snapshot = null;
	try {
		snapshot = JSON.parse(localStorage.getItem(STORE.snapshot));
	} catch {}

	// Read now, before the page adds its starter items.
	const raw = { yarn: localStorage.getItem(STORE.yarn), wip: localStorage.getItem(STORE.wip) };

	let revision = 0; // goes up on every edit and every accepted upload
	let sending = null;

	const statusLine = document.createElement("div");
	statusLine.setAttribute("aria-live", "polite");
	statusLine.style.cssText = "font-size:.8rem;opacity:.9";
	document.getElementById("countLine").after(statusLine);
	const status = (text) => {
		if (statusLine.textContent !== text) statusLine.textContent = text;
	};
	const failed = (error) => status(error.status === 401 ? DEAD_LINK : NOT_SAVED);

	// Until this browser has joined, keep the page covered so no edit gets overwritten.
	const uncover = snapshot ? null : cover("Getting your yarn…");

	function cover(message) {
		const behind = [...document.body.children];
		for (const element of behind) element.inert = true;
		const veil = document.createElement("div");
		veil.setAttribute("role", "status");
		veil.textContent = message;
		veil.style.cssText =
			"position:fixed;inset:0;z-index:10;display:grid;place-items:center;padding:1rem;text-align:center;background:var(--bg);font-size:1.2rem";
		document.body.append(veil);
		return () => {
			veil.remove();
			for (const element of behind) element.inert = false;
		};
	}

	// The server needs a text name and a unique text id on every item. An imported
	// file can repeat ids, so later copies get a suffix and both are kept.
	function clean(list) {
		const seen = new Set();
		const items = list.filter((item) => item && typeof item === "object");
		items.forEach((item, index) => {
			const wanted = String(item.id || "item-" + index).slice(0, 190);
			let id = wanted;
			for (let copy = 2; seen.has(id); copy++) id = wanted + "-" + copy;
			seen.add(id);
			item.id = id;
			item.name = String(item.name ?? "");
		});
		return items;
	}

	const entries = (kind, list) =>
		clean(list).map((item) => ({ kind, id: item.id, json: JSON.stringify(item) }));

	const snapshotOf = (yarns, wipList) => ({
		yarn: Object.fromEntries(entries("yarn", yarns).map((entry) => [entry.id, entry.json])),
		wip: Object.fromEntries(entries("wip", wipList).map((entry) => [entry.id, entry.json])),
	});

	// What differs from the snapshot. A null json means the item was deleted.
	function pending() {
		const changes = [];
		for (const [kind, list] of [
			["yarn", stash],
			["wip", wips],
		]) {
			const known = new Map(Object.entries(snapshot[kind]));
			for (const entry of entries(kind, list)) {
				if (known.get(entry.id) !== entry.json) changes.push(entry);
				known.delete(entry.id);
			}
			for (const id of known.keys()) changes.push({ kind, id, json: null });
		}
		return changes;
	}

	// As many changes as fit in one request. One too big to ever send is left out.
	function nextBatch(changes) {
		const batch = [];
		let bytes = 0;
		for (const change of changes) {
			const size = new Blob([change.json ?? JSON.stringify(change.id)]).size + 50;
			if (size > BATCH_BYTES) continue;
			if (bytes + size > BATCH_BYTES) break;
			bytes += size;
			batch.push(change);
		}
		return batch;
	}

	async function api(path, body) {
		const response = await fetch(base + path, {
			method: body ? "POST" : "GET",
			headers: {
				Authorization: "Bearer " + key,
				...(body && { "Content-Type": "application/json" }),
			},
			body: body && JSON.stringify(body),
			cache: "no-store",
			signal: AbortSignal.timeout(15000),
		});
		if (!response.ok)
			throw Object.assign(new Error("HTTP " + response.status), { status: response.status });
		return response.json();
	}

	const upload = (batch, onlyMissing) =>
		api("/changes", {
			put: batch
				.filter((c) => c.json !== null)
				.map((c) => ({ kind: c.kind, item: JSON.parse(c.json) })),
			remove: batch.filter((c) => c.json === null).map((c) => ({ kind: c.kind, id: c.id })),
			onlyMissing,
		});

	// The stored lists and snapshot are read back as a pair, so one tab writes all
	// three together. Otherwise another tab's older list would look like deletions.
	function persist() {
		try {
			clean(stash);
			clean(wips);
			localStorage.setItem(STORE.yarn, JSON.stringify(stash));
			localStorage.setItem(STORE.wip, JSON.stringify(wips));
			localStorage.setItem(STORE.snapshot, JSON.stringify(snapshot));
		} catch {
			// Storage is full. With no snapshot, the next load takes the server's copy.
			localStorage.removeItem(STORE.snapshot);
		}
	}

	// One upload at a time. Edits made meanwhile go in the next round of the loop.
	function flush() {
		sending ??= send().finally(() => {
			sending = null;
		});
		return sending;
	}

	async function send() {
		try {
			for (let changes = pending(); changes.length; changes = pending()) {
				const batch = nextBatch(changes);
				if (!batch.length) {
					status(NOT_SAVED);
					return false;
				}
				await upload(batch, false);
				for (const { kind, id, json } of batch) {
					if (json === null) delete snapshot[kind][id];
					else snapshot[kind][id] = json;
				}
				revision++;
				persist();
			}
			status(SAVED);
			return true;
		} catch (error) {
			failed(error);
			return false;
		}
	}

	// Replace the page's lists with the server's.
	function adopt({ yarns, wips: serverWips }) {
		const next = snapshotOf(yarns, serverWips);
		const differs = JSON.stringify([yarns, serverWips]) !== JSON.stringify([stash, wips]);
		snapshot = next;
		if (differs) {
			stash = yarns;
			wips = serverWips;
		}
		persist();
		if (differs) render();
		status(SAVED);
	}

	const editing = () =>
		document.activeElement?.matches("input,select,textarea") ||
		["yarnFormCard", "wipFormCard"].some(
			(id) => document.getElementById(id).style.display !== "none",
		);

	async function pull() {
		if (!(await flush())) return;
		const before = revision;
		try {
			const data = await api("/list");
			// Out of date if anything changed meanwhile, and a re-render would disrupt typing.
			if (revision === before && !pending().length && !editing()) adopt(data);
		} catch (error) {
			failed(error);
		}
	}

	// First visit with this link. Safe to run again after a failure at any point:
	// the backup is written once, and the upload never overwrites or revives.
	async function join() {
		try {
			for (const [name, value] of [
				[STORE.yarnBackup, raw.yarn],
				[STORE.wipBackup, raw.wip],
			]) {
				if (value !== null && localStorage.getItem(name) === null)
					localStorage.setItem(name, value);
			}
			if (moving) {
				let rest = [
					...entries("yarn", JSON.parse(raw.yarn) ?? []),
					...entries("wip", JSON.parse(raw.wip) ?? []),
				];
				while (rest.length) {
					const batch = nextBatch(rest);
					if (!batch.length) throw new Error("An item is too big to upload");
					await upload(batch, true);
					rest = rest.filter((change) => !batch.includes(change));
				}
			}
			if (isOldSite) {
				localStorage.setItem(STORE.moved, "1");
				goHome();
				return;
			}
			adopt(await api("/list"));
		} catch (error) {
			failed(error);
		} finally {
			uncover();
		}
	}

	window.yarnSync = {
		// Called once the page has drawn itself.
		start() {
			if (snapshot) pull();
			else join();
			addEventListener("online", () => {
				if (snapshot) pull();
			});
			document.addEventListener("visibilitychange", () => {
				if (snapshot && !document.hidden) pull();
			});
		},
		// Called by the page just before it stores a list.
		changed() {
			revision++;
			if (snapshot) {
				persist();
				flush();
			} else {
				// Another tab may have joined since this one loaded. Its snapshot does not
				// describe these lists, so drop it and join again on the next load.
				localStorage.removeItem(STORE.snapshot);
			}
		},
	};
})();
