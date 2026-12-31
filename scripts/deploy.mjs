// Deploys the page, the API and the database to Cloudflare. Safe to run again.
//   ACCESS_KEY=... node scripts/deploy.mjs production
//   node scripts/deploy.mjs review <PR number>
//   node scripts/deploy.mjs delete-review <PR number>
// Each one is a Worker and a D1 database with the same name.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdirSync, writeFileSync } from "node:fs";

const [action, number] = process.argv.slice(2);
const isProduction = action === "production" && number === undefined;
if (!isProduction && !(/^(delete-)?review$/.test(action ?? "") && /^\d+$/.test(number ?? ""))) {
	throw new Error("Usage: node scripts/deploy.mjs production | review <PR> | delete-review <PR>");
}
const name = isProduction ? "yarn-stash" : `yarn-stash-pr-${number}`;
// A review app's key is not a secret. Its link is posted on the public pull request
// and only opens test data.
const key = isProduction ? process.env.ACCESS_KEY : "review";
const SECRETS_FILE = ".cloudflare/deploy-secrets.json";

function cf(command) {
	const { status, stdout } = spawnSync(`npx cf ${command}`, {
		shell: true,
		encoding: "utf8",
		stdio: ["ignore", "pipe", "inherit"],
		env: { ...process.env, WORKER_NAME: name },
	});
	if (status !== 0) {
		throw new Error(`cf ${command} failed.\n${stdout}`);
	}
	return stdout;
}

function findDatabase() {
	return JSON.parse(cf(`d1 list --name ${name}`)).find((database) => database.name === name);
}

function deploy() {
	if (!key) {
		throw new Error("Set ACCESS_KEY to the key in the private link.");
	}
	if (!findDatabase()) {
		cf(`d1 create --name ${name}`);
	}
	cf(`d1 migrations apply ${findDatabase().uuid}`);

	mkdirSync(".cloudflare", { recursive: true });
	writeFileSync(SECRETS_FILE, JSON.stringify({ ACCESS_KEY: key }));
	// cf prints the address to stderr.
	const output = cf(`deploy --secrets-file ${SECRETS_FILE} 2>&1`);
	const address = output.match(/https:\/\/[\w.-]+\.workers\.dev/)?.[0];
	if (!address) {
		throw new Error(`No address in the deploy output.\n${output}`);
	}

	// Never print the production key: the workflow logs are public.
	const link = isProduction ? address : `${address}/#key=${key}&move=1`;
	console.log(link);
	if (process.env.GITHUB_OUTPUT) {
		appendFileSync(process.env.GITHUB_OUTPUT, `link=${link}\n`);
	}
}

function deleteReview() {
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

if (action === "delete-review") {
	deleteReview();
} else {
	deploy();
}
