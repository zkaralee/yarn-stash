// Loads a backup (the saved output of GET /list) into the API:
//   node scripts/restore.mjs <API_URL> backup.json
// It goes through the API because D1 limits SQL statements to 100KB, and a
// yarn with a photo is bigger than that.
import { readFileSync } from "node:fs";

const [url, file] = process.argv.slice(2);
if (!url || !file) {
	throw new Error("Usage: node scripts/restore.mjs <API_URL> <backup.json>");
}

const { yarns, wips, photos = {} } = JSON.parse(readFileSync(file, "utf8"));
const entries = [
	...yarns.map((item) => ({ kind: "yarn", item })),
	...wips.map((item) => ({ kind: "wip", item })),
];

async function send(put) {
	const response = await fetch(new URL("/changes", url), {
		method: "POST",
		headers: { "Content-Type": "application/json" },
		body: JSON.stringify({ put }),
	});
	if (!response.ok) {
		throw new Error(`Restore stopped: ${response.status} ${await response.text()}`);
	}
}

// Photos first, so that no yarn points at a missing one. A photo's address comes from
// its content, so it gets the same one back.
for (const photo of Object.values(photos)) {
	const body = Buffer.from(photo.slice(photo.indexOf(",") + 1), "base64");
	const response = await fetch(new URL("/photos", url), { method: "POST", body });
	if (!response.ok) {
		throw new Error(`Restore stopped: ${response.status} ${await response.text()}`);
	}
}

// One request at a time, in order, each under the API's size limit.
let batch = [];
let size = 0;
for (const entry of entries) {
	const bytes = Buffer.byteLength(JSON.stringify(entry));
	if (batch.length && size + bytes > 1_800_000) {
		await send(batch);
		batch = [];
		size = 0;
	}
	batch.push(entry);
	size += bytes;
}
await send(batch);
console.log(`Restored ${yarns.length} yarns and ${wips.length} WIPs.`);
