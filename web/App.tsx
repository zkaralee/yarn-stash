import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from "react";

import { Ball } from "./Ball.tsx";
import { AppContext, removeItem } from "./context.ts";
import type { AppTools } from "./context.ts";
import { FilesMenu } from "./FilesMenu.tsx";
import { ProjectsPage } from "./ProjectsPage.tsx";
import { ProjectForm, ProjectView } from "./ProjectSheet.tsx";
import { goToPage, useRoute } from "./router.ts";
import type { Page, Sheet } from "./router.ts";
import { SideSheet } from "./SideSheet.tsx";
import { FIRST_LOOK, StashPage } from "./StashPage.tsx";
import type { State, Store, Sync } from "./store.ts";
import { YarnForm, YarnView } from "./YarnSheet.tsx";

const SYNC_TEXT: Record<Sync, string> = {
	saving: "Saving…",
	saved: "Saved online",
	retrying: "Not saved online yet. Trying again soon.",
	"too-big": "One item is too big to save online. Give it a smaller photo.",
};

const TOAST_MS = 10_000;
const PINK_YARN = { colorHex: "#e8759d", weight: "Worsted" };

type Toast = { text: string; undo?: () => void };

export function App({ store }: { store: Store }) {
	const state = useSyncExternalStore(store.subscribe, store.getState);
	const [toast, setToast] = useState<Toast | null>(null);

	useEffect(() => {
		if (!toast) {
			return undefined;
		}
		const timer = setTimeout(() => setToast(null), TOAST_MS);
		return () => clearTimeout(timer);
	}, [toast]);

	const say = useCallback((text: string, undo?: () => void) => setToast({ text, undo }), []);
	const tools = useMemo<AppTools>(
		() => ({
			state,
			update: store.update,
			say,
			remove: (kind, id) => removeItem(store, kind, id, say),
		}),
		[state, store, say],
	);

	return (
		<AppContext value={tools}>
			{state.phase === "ready" ? <Ready state={state} /> : <Waiting state={state} store={store} />}
			<div className="toasts" role="status">
				{toast && (
					<div className="toast">
						{toast.text}
						{toast.undo && (
							<button
								type="button"
								onClick={() => {
									toast.undo?.();
									setToast(null);
								}}
							>
								Undo
							</button>
						)}
					</div>
				)}
			</div>
		</AppContext>
	);
}

function Waiting({ state, store }: { state: State; store: Store }) {
	if (state.phase === "joining") {
		return (
			<div className="fullscreen" role="status">
				<Ball yarn={PINK_YARN} className="rolling" awake />
				<p>Getting your yarn…</p>
			</div>
		);
	}
	return (
		<div className="fullscreen" role="alert">
			<Ball yarn={PINK_YARN} />
			<h1>Can’t reach your stash</h1>
			<p>Nothing is lost. Check your internet connection, then try again.</p>
			<button type="button" className="button" onClick={store.retry}>
				Try again
			</button>
		</div>
	);
}

function Ready({ state }: { state: State }) {
	const { page, sheet } = useRoute();
	// Kept here, so that a visit to the projects doesn't clear the filters.
	const [look, setLook] = useState(FIRST_LOOK);
	return (
		<>
			<header className="top">
				<div className="wrap">
					<div>
						<h1>My Yarn Stash</h1>
						<p className={`sync ${state.sync}`} role="status">
							{SYNC_TEXT[state.sync]}
						</p>
					</div>
					<nav aria-label="Pages">
						<PageLink page="stash" current={page}>
							Stash
						</PageLink>
						<PageLink page="projects" current={page}>
							Projects
						</PageLink>
					</nav>
					<FilesMenu />
				</div>
			</header>
			<main className="wrap">
				{page === "stash" ? <StashPage look={look} setLook={setLook} /> : <ProjectsPage />}
			</main>
			{sheet && <OpenSheet sheet={sheet} />}
		</>
	);
}

type PageLinkProps = { page: Page; current: Page; children: string };

function PageLink({ page, current, children }: PageLinkProps) {
	return (
		<a
			href={page === "projects" ? "#/projects" : "#/"}
			aria-current={page === current ? "page" : undefined}
			onClick={(event) => {
				event.preventDefault();
				goToPage(page);
			}}
		>
			{children}
		</a>
	);
}

function OpenSheet({ sheet }: { sheet: Sheet }) {
	const id = sheet.mode === "new" ? undefined : sheet.id;
	const Form = sheet.kind === "yarn" ? YarnForm : ProjectForm;
	const View = sheet.kind === "yarn" ? YarnView : ProjectView;
	const verb = { new: "Add", edit: "Edit", view: "About" }[sheet.mode];
	return (
		<SideSheet name={`${verb} ${sheet.kind}`}>
			{sheet.mode === "view" ? <View key={id} id={sheet.id} /> : <Form key={id ?? "new"} id={id} />}
		</SideSheet>
	);
}
