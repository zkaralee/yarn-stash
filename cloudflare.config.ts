import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/server/index.ts" with { type: "cf-worker" };

// Any fixed UUID. It names the database `cf dev` keeps on your machine, so that
// `npm run dev` can migrate it. The deployed database is found by its name.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

// Set by scripts/review.mjs. A review app has its own Worker and its own database.
const reviewApp = process.env.REVIEW_APP;

export default defineConfig(({ mode }) => ({
	worker: {
		name: reviewApp ?? "yarn-stash-api",
		compatibilityDate: "2026-12-17",
		entrypoint,
		// No invocation logs: they record request headers, which carry the key.
		observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
		env: {
			DB: bindings.d1({
				name: reviewApp ?? "yarn-stash",
				...(mode === "development" && { id: LOCAL_DATABASE_ID }),
			}),
			ACCESS_KEY: bindings.secret(),
			ALLOWED_ORIGIN: bindings.text("https://zkaralee.github.io"),
		},
	},
}));
