import { bindings, defineConfig } from "cf/config";
import * as entrypoint from "./src/index.ts" with { type: "cf-worker" };

// Any fixed UUID. It names the database `cf dev` keeps on your machine, so that
// `npm run dev` can migrate it. The deployed database is found by its name.
const LOCAL_DATABASE_ID = "00000000-0000-4000-8000-000000000000";

export default defineConfig(({ mode }) => ({
	worker: {
		name: "yarn-stash-api",
		compatibilityDate: "2026-12-17",
		entrypoint,
		// No invocation logs: they record request headers, which carry the key.
		observability: { enabled: true, logs: { enabled: true, invocationLogs: false } },
		env: {
			DB: bindings.d1({
				name: "yarn-stash",
				...(mode === "development" && { id: LOCAL_DATABASE_ID }),
			}),
			ACCESS_KEY: bindings.secret(),
			ALLOWED_ORIGIN: bindings.text("https://zkaralee.github.io"),
			// "yes" only under `cf dev`, so a page served from http://localhost can call it.
			ALLOW_LOCALHOST: bindings.text(mode === "development" ? "yes" : "no"),
		},
	},
}));
