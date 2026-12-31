import { createContext, use } from "react";

import type { Lists } from "./model.ts";
import type { State, Store } from "./store.ts";

type Say = (text: string, undo?: () => void) => void;

export type AppTools = {
	state: State;
	update: Store["update"];
	/** Shows a short message, with an Undo button if there is a way back. */
	say: Say;
	remove: (kind: "yarn" | "project", id: string) => void;
};

export const AppContext = createContext<AppTools | null>(null);

export function useApp(): AppTools {
	const tools = use(AppContext);
	if (!tools) {
		throw new Error("useApp needs an AppContext around it.");
	}
	return tools;
}

/** Swaps the item with the same id for the new one, or adds it at the end. */
export function putItem<T extends { id: string }>(list: Array<T>, item: T): Array<T> {
	return list.some((other) => other.id === item.id)
		? list.map((other) => (other.id === item.id ? { ...other, ...item } : other))
		: [...list, item];
}

function without<T extends { id: string }>(list: Array<T>, id: string) {
	const index = list.findIndex((item) => item.id === id);
	const item = list[index];
	return {
		item,
		rest: list.filter((other) => other.id !== id),
		putBack: (now: Array<T>): Array<T> =>
			!item || now.some((other) => other.id === id) ? now : now.toSpliced(index, 0, item),
	};
}

export function removeItem(store: Store, kind: "yarn" | "project", id: string, say: Say): void {
	const lists: Lists = store.getState();
	if (kind === "yarn") {
		const { item, rest, putBack } = without(lists.yarns, id);
		store.update((now) => ({ ...now, yarns: rest }));
		say(`Deleted ${item?.name ?? "yarn"}.`, () =>
			store.update((now) => ({ ...now, yarns: putBack(now.yarns) })),
		);
	} else {
		const { item, rest, putBack } = without(lists.wips, id);
		store.update((now) => ({ ...now, wips: rest }));
		say(`Deleted ${item?.name ?? "project"}.`, () =>
			store.update((now) => ({ ...now, wips: putBack(now.wips) })),
		);
	}
}
