// Creates or updates the review app for a pull request, or deletes it:
//   node scripts/review.mjs up <PR number>
//   node scripts/review.mjs down <PR number>
// Each review app is a Worker and a D1 database, both named yarn-stash-pr-<number>.
// Both commands are safe to run again.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";

const [action, number] = process.argv.slice(2);
if (!["up", "down"].includes(action) || !/^\d+$/.test(number ?? "")) {
	throw new Error("Usage: node scripts/review.mjs up|down <PR number>");
}
const name = `yarn-stash-pr-${number}`;
// Not a secret. The link is posted on the public pull request and only opens test data.
const KEY = "review";
const SECRETS_FILE = ".cloudflare/review-secrets.json";

function cf(command) {
	const { status, stdout } = spawnSync(`npx cf ${command}`, {
		shell: true,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
		env: { ...process.env, REVIEW_APP: name },
	});
	if (status !== 0) {
		throw new Error(`cf ${command} failed.\n${stdout}`);
	}
	return stdout;
}

function findDatabase() {
	return JSON.parse(cf(`d1 list --name ${name}`)).find((database) => database.name === name);
}

function up() {
	if (!findDatabase()) {
		cf(`d1 create --name ${name}`);
	}
	cf(`d1 migrations apply ${findDatabase().uuid}`);

	mkdirSync(".cloudflare", { recursive: true });
	writeFileSync(SECRETS_FILE, JSON.stringify({ ACCESS_KEY: KEY }));
	// cf prints the address to stderr.
	const output = cf(`deploy --secrets-file ${SECRETS_FILE} 2>&1`);
	const address = output.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
	if (!address) {
		throw new Error(`No address in the deploy output.\n${output}`);
	}

	const link = `${address}/#key=${KEY}&move=1`;
	console.log(link);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `link=${link}\n`);
	}
}

function down() {
	const workers = JSON.parse(cf("workers list --per-page 100"));
	if (workers.some((worker) => worker.name === name)) {
		cf(`workers delete ${name} --force`);
	}
	const database = findDatabase();
	if (database) {
		cf(`d1 delete ${database.uuid} --force`);
	}
	console.log(`Deleted ${name}.`);
}

if (action === "up") {
	up();
} else {
	down();
}
