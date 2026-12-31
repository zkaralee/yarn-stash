import { useId, useState } from "react";

import { Ball } from "./Ball.tsx";
import { putItem, useApp } from "./context.ts";
import { useDraft } from "./drafts.ts";
import type { Drafts } from "./drafts.ts";
import { Fabric, linkedYarns } from "./Fabric.tsx";
import { Choice, ChooseMany, Field } from "./fields.tsx";
import { isFinished, STATUSES } from "./model.ts";
import type { Wip, Yarn } from "./model.ts";
import { closeSheet, openSheet } from "./router.ts";
import { Gone } from "./YarnSheet.tsx";

const STATUS_OPTIONS = STATUSES.map((status) => ({ value: status, label: status }));

const yarnName = (yarn: Yarn): string =>
	[`${yarn.brand} ${yarn.name}`.trim(), yarn.color].filter(Boolean).join(" in ");

type ProgressProps = {
	value: number;
	onSlide: (value: number) => void;
	/** The slider was let go. */
	onDone?: () => void;
	onType: (value: number) => void;
};

/** A slider for the feel of it, and a box for an exact number. */
function Progress({ value, onSlide, onDone, onType }: ProgressProps) {
	const slider = useId();
	// What is in the box while someone types, which can be empty for a moment.
	const [typed, setTyped] = useState<string | null>(null);
	return (
		<div className="progress wide">
			<div>
				<label htmlFor={slider}>Progress</label>
				<label className="percent">
					<input
						type="number"
						aria-label="Percent done"
						min="0"
						max="100"
						step="any"
						value={typed ?? value}
						onChange={(event) => {
							const text = event.target.value;
							setTyped(text);
							if (text !== "") {
								onType(Math.min(100, Math.max(0, Math.round(Number(text)))));
							}
						}}
						onBlur={() => setTyped(null)}
					/>
					%
				</label>
			</div>
			<input
				id={slider}
				type="range"
				min="0"
				max="100"
				value={value}
				onChange={(event) => onSlide(Number(event.target.value))}
				onPointerUp={onDone}
				onKeyUp={onDone}
				onBlur={onDone}
			/>
		</div>
	);
}

export function ProjectView({ id }: { id: string }) {
	const { state, update, remove } = useApp();
	// Where the slider is while it moves. It is saved once, when it is let go.
	const [sliding, setSliding] = useState<number | null>(null);
	const wip = state.wips.find((item) => item.id === id);
	if (!wip) {
		return <Gone what="project" />;
	}
	const yarns = linkedYarns(wip, state.yarns);
	const progress = sliding ?? wip.progress;
	const change = (fields: Partial<Wip>) =>
		update((lists) => ({
			...lists,
			wips: lists.wips.map((now) => (now.id === id ? { ...now, ...fields } : now)),
		}));

	return (
		<>
			<div className="hero plain">
				<Fabric progress={progress} yarns={yarns} />
			</div>
			<h2>{wip.name}</h2>
			<Progress
				value={progress}
				onSlide={setSliding}
				onDone={() => {
					if (sliding !== null && sliding !== wip.progress) {
						change({ progress: sliding });
					}
					setSliding(null);
				}}
				onType={(typed) => change({ progress: typed })}
			/>
			<Choice
				legend="Status"
				options={STATUS_OPTIONS}
				value={wip.status}
				onChange={(status) => change({ status })}
			/>

			<h3>Yarn</h3>
			{wip.yarn && <p>{wip.yarn}</p>}
			{!wip.yarn && yarns.length === 0 && <p className="soft">No yarn picked yet.</p>}
			<ul className="rows">
				{yarns.map((yarn) => (
					<li key={yarn.id}>
						<button
							type="button"
							className="row with-ball"
							onClick={() => openSheet({ kind: "yarn", mode: "view", id: yarn.id })}
						>
							<Ball yarn={yarn} awake={!isFinished(wip)} />
							<strong>{yarnName(yarn)}</strong>
							<span className="soft">
								{[
									yarn.weight,
									yarn.comp || yarn.fiber,
									yarn.yards && `${yarn.yards} yards`,
									yarn.grams && `${yarn.grams} g`,
								]
									.filter(Boolean)
									.join(", ")}
							</span>
						</button>
					</li>
				))}
			</ul>

			{wip.tool && (
				<>
					<h3>Needles or hook</h3>
					<p>{wip.tool}</p>
				</>
			)}
			{wip.notes && (
				<>
					<h3>Notes</h3>
					<p className="notes">{wip.notes}</p>
				</>
			)}

			<div className="actions">
				<button
					type="button"
					className="button"
					onClick={() => openSheet({ kind: "project", mode: "edit", id })}
				>
					Edit project
				</button>
				<button
					type="button"
					className="button danger"
					onClick={() => {
						closeSheet();
						remove("project", id);
					}}
				>
					Delete
				</button>
			</div>
		</>
	);
}

const draftOf = (wip: Wip | undefined): Omit<Wip, "id"> => ({
	name: wip?.name ?? "",
	yarn: wip?.yarn ?? "",
	tool: wip?.tool ?? "",
	status: wip?.status ?? "In progress",
	progress: wip?.progress ?? 0,
	notes: wip?.notes ?? "",
	yarnIds: wip?.yarnIds ?? [],
});

const drafts: Drafts<Omit<Wip, "id">> = new Map();

export function ProjectForm({ id }: { id?: string }) {
	const { state, update } = useApp();
	const wip = state.wips.find((item) => item.id === id);
	const { draft, restored, change, reset, forget } = useDraft(
		drafts,
		id ?? "new project",
		draftOf(wip),
	);
	if (id && !wip) {
		return <Gone what="project" />;
	}

	const save = () => {
		const name = draft.name.trim();
		if (!name) {
			return;
		}
		const saved: Wip = {
			...draft,
			id: id ?? crypto.randomUUID(),
			name,
			yarn: draft.yarn.trim(),
			tool: draft.tool.trim(),
			notes: draft.notes.trim(),
		};
		update((lists) => ({ ...lists, wips: putItem(lists.wips, saved) }));
		forget();
		openSheet({ kind: "project", mode: "view", id: saved.id });
	};

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<div className="hero plain">
				<Fabric progress={draft.progress} yarns={linkedYarns(draft, state.yarns)} />
			</div>
			<h2>{wip ? `Edit ${wip.name}` : "Add project"}</h2>
			{restored && <p className="note">These are your unsaved changes from earlier.</p>}
			<div className="fields">
				<Field
					label="Project name"
					wide
					required
					value={draft.name}
					onChange={(name) => change({ name })}
				/>
				<Progress
					value={draft.progress}
					onSlide={(progress) => change({ progress })}
					onType={(progress) => change({ progress })}
				/>
				<Choice
					legend="Status"
					options={STATUS_OPTIONS}
					value={draft.status}
					onChange={(status) => change({ status })}
				/>
				<ChooseMany
					legend="Yarn from your stash"
					options={state.yarns.map((yarn) => ({
						value: yarn.id,
						search: `${yarnName(yarn)} ${yarn.weight}`,
						label: (
							<>
								<Ball yarn={yarn} awake={draft.yarnIds.includes(yarn.id)} />
								{yarnName(yarn)}
							</>
						),
					}))}
					values={draft.yarnIds}
					onChange={(yarnIds) => change({ yarnIds })}
					searchLabel="Find a yarn"
					empty="Your stash is empty. You can describe the yarn below instead."
				/>
				<Field
					label="Yarn, in your own words"
					wide
					value={draft.yarn}
					onChange={(yarn) => change({ yarn })}
				/>
				<Field
					label="Needle or hook size"
					wide
					placeholder="4.5mm knitting needles"
					value={draft.tool}
					onChange={(tool) => change({ tool })}
				/>
				<label className="field wide">
					<span>Notes, size or pattern</span>
					<textarea
						rows={3}
						value={draft.notes}
						onChange={(event) => change({ notes: event.target.value })}
					/>
				</label>
			</div>
			<div className="actions">
				<button type="submit" className="button">
					Save project
				</button>
				<button type="button" className="button quiet" onClick={reset}>
					{wip ? "Reset" : "Clear"}
				</button>
			</div>
		</form>
	);
}
