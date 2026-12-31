import { useSyncExternalStore } from "react";
import { flushSync } from "react-dom";

export type Page = "stash" | "projects";
/** What is open in the side sheet, over the page. */
export type Sheet =
	| { kind: "yarn" | "project"; mode: "view" | "edit"; id: string }
	| { kind: "yarn" | "project"; mode: "new" };
export type Route = { page: Page; sheet: Sheet | null };

const PAGE_OF = { yarn: "stash", project: "projects" } as const;

function sheetFrom(hash: string): Sheet | null {
	const [, kind, id, mode] = /^#\/(yarn|project)\/([^/]+)(?:\/(edit))?$/.exec(hash) ?? [];
	if ((kind !== "yarn" && kind !== "project") || !id) {
		const added = /^#\/add-(yarn|project)$/.exec(hash)?.[1];
		return added === "yarn" || added === "project" ? { kind: added, mode: "new" } : null;
	}
	try {
		return { kind, mode: mode === "edit" ? "edit" : "view", id: decodeURIComponent(id) };
	} catch {
		return null;
	}
}

function hashOf(sheet: Sheet): string {
	if (sheet.mode === "new") {
		return `#/add-${sheet.kind}`;
	}
	const base = `#/${sheet.kind}/${encodeURIComponent(sheet.id)}`;
	return sheet.mode === "edit" ? `${base}/edit` : base;
}

const pageHash = (page: Page): string => (page === "projects" ? "#/projects" : "#/");

// A sheet opens over whichever page was showing. On a direct link, that is its own list.
function read(previous: Page | null): Route {
	const sheet = sheetFrom(location.hash);
	if (sheet) {
		return { page: previous ?? PAGE_OF[sheet.kind], sheet };
	}
	return { page: location.hash === "#/projects" ? "projects" : "stash", sheet: null };
}

let route: Route = read(null);
const listeners = new Set<() => void>();

const listBall = (sheet: Sheet | null): HTMLElement | null =>
	sheet && sheet.mode !== "new"
		? document.querySelector<HTMLElement>(`[data-ball="${CSS.escape(sheet.id)}"]`)
		: null;

// Opening a yarn grows its ball out of the list, and closing puts it back. The ball in
// the sheet is always named "ball" in the styles, so the one in the list borrows the name.
function show(next: Route): void {
	const previous = route;
	const commit = () => {
		route = next;
		for (const listener of listeners) {
			listener();
		}
	};
	const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
	if (still || !("startViewTransition" in document) || document.hidden) {
		commit();
		return;
	}
	const from = previous.sheet ? null : listBall(next.sheet);
	from?.style.setProperty("view-transition-name", "ball");
	let to: HTMLElement | null = null;
	const transition = document.startViewTransition(() => {
		from?.style.removeProperty("view-transition-name");
		flushSync(commit);
		to = next.sheet ? null : listBall(previous.sheet);
		to?.style.setProperty("view-transition-name", "ball");
	});
	// A skipped transition still ran the update, so there is nothing to handle.
	transition.ready.catch(() => {});
	void transition.finished.finally(() => to?.style.removeProperty("view-transition-name"));
}

addEventListener("popstate", () => show(read(route.page)));

export function goToPage(page: Page): void {
	if (route.page !== page || route.sheet) {
		history.pushState(null, "", pageHash(page));
		show({ page, sheet: null });
	}
}

// Going from one sheet to another replaces it, so Back always leads to the page.
export function openSheet(sheet: Sheet): void {
	if (route.sheet) {
		history.replaceState(history.state, "", hashOf(sheet));
	} else {
		history.pushState({ overPage: true }, "", hashOf(sheet));
	}
	show({ page: route.page, sheet });
}

export function closeSheet(): void {
	if (!route.sheet) {
		return;
	}
	const state: unknown = history.state;
	if (typeof state === "object" && state !== null && "overPage" in state) {
		history.back();
	} else {
		history.replaceState(null, "", pageHash(route.page));
		show({ page: route.page, sheet: null });
	}
}

const subscribe = (listener: () => void): (() => void) => {
	listeners.add(listener);
	return () => listeners.delete(listener);
};

export const useRoute = (): Route => useSyncExternalStore(subscribe, () => route);
