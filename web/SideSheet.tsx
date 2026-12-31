import { useEffect, useLayoutEffect, useRef } from "react";
import type { ReactNode } from "react";

import { closeSheet } from "./router.ts";

/** Everything about one item, over the list. Closes with Escape, Back or a click outside. */
export function SideSheet({ name, children }: { name: string; children: ReactNode }) {
	const dialog = useRef<HTMLDialogElement>(null);

	useLayoutEffect(() => {
		const element = dialog.current;
		element?.showModal();
		// Closing before it leaves the page hands focus back to where it was.
		return () => element?.close();
	}, []);

	useEffect(() => {
		dialog.current?.scrollTo(0, 0);
	}, [name]);

	return (
		// The browser gives a dialog its own keyboard handling, and Escape fires `cancel`.
		<dialog
			ref={dialog}
			className="sheet"
			aria-label={name}
			onCancel={(event) => {
				event.preventDefault();
				closeSheet();
			}}
			onMouseDown={(event) => {
				if (event.target === event.currentTarget) {
					closeSheet();
				}
			}}
		>
			<div className="sheet-body">
				<button type="button" className="icon close" aria-label="Close" onClick={closeSheet}>
					<svg viewBox="0 0 24 24" aria-hidden="true">
						<path d="M6 6l12 12M18 6L6 18" />
					</svg>
				</button>
				{children}
			</div>
		</dialog>
	);
}
