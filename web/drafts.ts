import { useState } from "react";

// What was typed in a form that isn't saved yet. It outlives the form, so closing the
// sheet by accident loses nothing: the next time that form opens, it is all still there.
export type Drafts<T> = Map<string, T>;

export function useDraft<T extends object>(drafts: Drafts<T>, key: string, initial: T) {
	const [draft, setDraft] = useState(() => drafts.get(key) ?? initial);
	const [restored, setRestored] = useState(() => drafts.has(key));

	return {
		draft,
		/** This form opened with changes from earlier. */
		restored,
		change: (fields: Partial<T>) => {
			// From the newest draft, since a photo can arrive while someone is typing.
			const next = { ...(drafts.get(key) ?? initial), ...fields };
			drafts.set(key, next);
			setDraft(next);
		},
		/** Back to the saved item, or to an empty form. */
		reset: () => {
			drafts.delete(key);
			setDraft(initial);
			setRestored(false);
		},
		forget: () => {
			drafts.delete(key);
		},
	};
}
