import "@fontsource/bagel-fat-one/latin.css";
import "@fontsource/zen-maru-gothic/latin-500.css";
import "@fontsource/zen-maru-gothic/latin-700.css";
import "./styles.css";

import { StrictMode } from "react";
import { createRoot } from "react-dom/client";

import { App } from "./App.tsx";
import { CrashScreen } from "./CrashScreen.tsx";
import { createStore } from "./store.ts";

// A browser that blocks site data throws here. The app still works, from the server.
function browserStorage(): Pick<Storage, "getItem" | "setItem" | "removeItem"> {
	try {
		return localStorage;
	} catch {
		const values = new Map<string, string>();
		return {
			getItem: (name) => values.get(name) ?? null,
			setItem: (name, value) => values.set(name, value),
			removeItem: (name) => values.delete(name),
		};
	}
}

const store = createStore({
	storage: browserStorage(),
	fetch: (...request) => fetch(...request),
	base: location.origin,
});
store.start();

const root = document.querySelector("#app");
if (root) {
	createRoot(root).render(
		<StrictMode>
			<CrashScreen>
				<App store={store} />
			</CrashScreen>
		</StrictMode>,
	);
}
