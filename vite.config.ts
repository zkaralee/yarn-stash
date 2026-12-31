import workersLint from "@cloudflare/oxlint-config/vite-plus";
import { cloudflare } from "@cloudflare/vite-plugin";
import { readFileSync } from "node:fs";
import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

// sync.js is a plain script that shares globals with the page, so Vite doesn't
// bundle it. It has to stay in the root while GitHub Pages still serves the old site.
const copySyncScript: Plugin = {
	name: "copy-sync-script",
	apply: "build",
	applyToEnvironment: (environment) => environment.name === "client",
	generateBundle() {
		this.emitFile({ type: "asset", fileName: "sync.js", source: readFileSync("sync.js") });
	},
};

export default defineConfig({
	plugins: [cloudflare(), copySyncScript],
	// Vite's own CORS handling is off so that local dev answers exactly as the Worker does.
	server: { port: 8787, strictPort: true, cors: false },
	fmt: { useTabs: true },
	// Run by the pre-commit hook in .vite-hooks. Fixes what it can and blocks the commit on the rest.
	staged: { "*": "vp check --fix" },
	lint: {
		extends: [workersLint],
		env: workersLint.env,
		ignorePatterns: [...(workersLint.ignorePatterns ?? []), "sync.js"],
		options: { typeAware: true, typeCheck: true },
		overrides: [
			{
				// `import * as entrypoint` lets defineConfig infer the Worker's types.
				// cf only reads the entrypoint's path and doesn't load the module.
				files: ["cloudflare.config.ts"],
				rules: { "import/no-namespace": "off" },
			},
			{
				// Workers Logs captures console output from the Worker.
				files: ["src/**", "scripts/**"],
				rules: {
					"no-console": ["error", { allow: ["log", "warn", "error"] }],
				},
			},
		],
	},
});
