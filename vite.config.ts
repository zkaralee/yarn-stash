import workersLint from "@cloudflare/oxlint-config/vite-plus";
import { cloudflare } from "@cloudflare/vite-plugin";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite-plus";
import type { Plugin } from "vite-plus";

// The root index.html and sync.js belong to the old site on GitHub Pages, so the app
// lives in web/ and this puts its page at the address "/".
const APP_PAGE = "web/index.html";
const servePageAtRoot: Array<Plugin> = [
	{
		name: "serve-page-at-root",
		apply: "serve",
		enforce: "pre",
		configureServer: {
			order: "pre",
			handler(server) {
				server.middlewares.use((request, _response, next) => {
					if (request.url === "/" || request.url?.startsWith("/?")) {
						request.url = request.url.replace("/", "/web/");
						// The Cloudflare plugin routes by the original address.
						request.originalUrl = request.url;
					}
					next();
				});
			},
		},
	},
	{
		name: "build-page-at-root",
		apply: "build",
		enforce: "post",
		generateBundle(_options, bundle) {
			const page = bundle[APP_PAGE];
			if (page) {
				page.fileName = "index.html";
			}
		},
	},
];

export default defineConfig({
	plugins: [servePageAtRoot, react(), cloudflare()],
	environments: { client: { build: { rollupOptions: { input: APP_PAGE } } } },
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
