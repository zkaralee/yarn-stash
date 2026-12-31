import { useState } from "react";

import { Ball } from "./Ball.tsx";
import { putItem, useApp } from "./context.ts";
import { useDraft } from "./drafts.ts";
import type { Drafts } from "./drafts.ts";
import { Choice, ChooseMany, Field } from "./fields.tsx";
import { colorOf, isFinished, listFibers, needleSize, WEIGHTS, wipsUsing } from "./model.ts";
import type { Yarn } from "./model.ts";
import { closeSheet, openSheet } from "./router.ts";

export function YarnView({ id }: { id: string }) {
	const { state, update, remove } = useApp();
	const [pastProject, setPastProject] = useState("");
	const yarn = state.yarns.find((item) => item.id === id);
	if (!yarn) {
		return <Gone what="yarn" />;
	}
	const projects = wipsUsing(yarn, state.wips);
	// From the newest list, in case another browser's change arrived a moment ago.
	const change = (edit: (now: Yarn) => Partial<Yarn>) =>
		update((lists) => ({
			...lists,
			yarns: lists.yarns.map((now) => (now.id === id ? { ...now, ...edit(now) } : now)),
		}));

	const facts: Array<[string, string]> = [
		["Weight", yarn.weight],
		["Fiber", yarn.fiber],
		["Composition", yarn.comp],
		["Yards", yarn.yards ? `${yarn.yards.toLocaleString()} per skein` : ""],
		["Grams", yarn.grams ? `${yarn.grams.toLocaleString()} per skein` : ""],
		["Location", yarn.location],
	];

	return (
		<>
			<div className="hero" style={{ "--yarn": colorOf(yarn) }}>
				{yarn.image && <img src={yarn.image} alt={`${yarn.name} ${yarn.color}`} />}
				<Ball
					yarn={yarn}
					awake={projects.some((wip) => !isFinished(wip))}
					className={yarn.image ? "small" : ""}
				/>
			</div>
			<h2>{yarn.name}</h2>
			<p className="subtitle">{[yarn.color, yarn.brand].filter(Boolean).join(" by ")}</p>

			<div className="amount">
				<div className="stepper" role="group" aria-label="Skeins">
					<button
						type="button"
						aria-label="One skein less"
						disabled={yarn.qty === 0}
						onClick={() => change((now) => ({ qty: Math.max(0, now.qty - 1) }))}
					>
						−
					</button>
					<output>
						<strong>{yarn.qty}</strong> {yarn.qty === 1 ? "skein" : "skeins"}
					</output>
					<button
						type="button"
						aria-label="One skein more"
						onClick={() => change((now) => ({ qty: now.qty + 1 }))}
					>
						+
					</button>
				</div>
				{yarn.yards > 0 && (
					<p>
						<strong>{(yarn.yards * yarn.qty).toLocaleString()}</strong> yards in all
					</p>
				)}
			</div>

			<dl>
				{facts.map(
					([label, value]) =>
						value && (
							<div key={label}>
								<dt>{label}</dt>
								<dd>{value}</dd>
							</div>
						),
				)}
			</dl>

			<h3>Projects using this yarn</h3>
			{projects.length === 0 && (
				<p className="soft">None yet. Link this yarn in a project and it wakes up.</p>
			)}
			<ul className="rows">
				{projects.map((wip) => (
					<li key={wip.id}>
						<button
							type="button"
							className="row"
							onClick={() => openSheet({ kind: "project", mode: "view", id: wip.id })}
						>
							<strong>{wip.name}</strong>
							<span className="soft">
								{[wip.status, `${wip.progress}%`, needleSize(wip.tool)].filter(Boolean).join(", ")}
							</span>
						</button>
					</li>
				))}
			</ul>

			<h3>Past projects</h3>
			<ul className="rows">
				{yarn.pastProjects.map((project, index) => (
					// Two past projects can share a name, so the position tells them apart.
					<li key={`${index}-${project}`} className="row">
						<span>{project}</span>
						<button
							type="button"
							className="icon"
							aria-label={`Remove ${project}`}
							onClick={() =>
								change((now) => ({
									pastProjects: now.pastProjects.filter((_, place) => place !== index),
								}))
							}
						>
							<svg viewBox="0 0 24 24" aria-hidden="true">
								<path d="M7 7l10 10M17 7L7 17" />
							</svg>
						</button>
					</li>
				))}
			</ul>
			<form
				className="add-row"
				onSubmit={(event) => {
					event.preventDefault();
					const name = pastProject.trim();
					if (name) {
						change((now) => ({ pastProjects: [...now.pastProjects, name] }));
						setPastProject("");
					}
				}}
			>
				<input
					aria-label="Past project"
					placeholder="Hat 2024"
					value={pastProject}
					onChange={(event) => setPastProject(event.target.value)}
				/>
				<button type="submit" className="button quiet">
					Add
				</button>
			</form>

			<div className="actions">
				<button
					type="button"
					className="button"
					onClick={() => openSheet({ kind: "yarn", mode: "edit", id })}
				>
					Edit yarn
				</button>
				<button
					type="button"
					className="button danger"
					onClick={() => {
						closeSheet();
						remove("yarn", id);
					}}
				>
					Delete
				</button>
			</div>
		</>
	);
}

/** Another browser can delete an item while it is open here, and a link can be old. */
export function Gone({ what }: { what: string }) {
	return (
		<div className="empty">
			<h2>This {what} isn’t here any more</h2>
			<button type="button" className="button" onClick={closeSheet}>
				Back to the list
			</button>
		</div>
	);
}

const WEIGHT_OPTIONS = [
	{ value: "", label: "Not sure" },
	...WEIGHTS.map((weight) => ({ value: weight, label: weight })),
];

/** Zero means "not filled in", so the box is empty. */
const number = (value: number | undefined): string => (value ? String(value) : "");

function draftOf(yarn: Yarn | undefined) {
	return {
		name: yarn?.name ?? "",
		brand: yarn?.brand ?? "",
		color: yarn?.color ?? "",
		colorHex: yarn ? colorOf(yarn) : "#e8e0d3",
		weight: yarn?.weight ?? "",
		fibers: listFibers(yarn?.fiber ?? ""),
		moreFibers: "",
		comp: yarn?.comp ?? "",
		qty: String(yarn?.qty ?? 1),
		yards: number(yarn?.yards),
		grams: number(yarn?.grams),
		location: yarn?.location ?? "",
		image: yarn?.image ?? "",
	};
}

const drafts: Drafts<ReturnType<typeof draftOf>> = new Map();

const used = (values: Array<string>): Array<string> => [...new Set(values)].filter(Boolean);

export function YarnForm({ id }: { id?: string }) {
	const { state, update } = useApp();
	const yarn = state.yarns.find((item) => item.id === id);
	const { draft, restored, change, reset, forget } = useDraft(
		drafts,
		id ?? "new yarn",
		draftOf(yarn),
	);
	if (id && !yarn) {
		return <Gone what="yarn" />;
	}

	const save = () => {
		const name = draft.name.trim();
		if (!name) {
			return;
		}
		const saved: Yarn = {
			id: id ?? crypto.randomUUID(),
			name,
			brand: draft.brand.trim(),
			color: draft.color.trim(),
			colorHex: draft.colorHex,
			weight: draft.weight,
			fiber: used([...draft.fibers, ...listFibers(draft.moreFibers)]).join(", "),
			comp: draft.comp.trim(),
			qty: Number(draft.qty) || 0,
			yards: Number(draft.yards) || 0,
			grams: Number(draft.grams) || 0,
			location: draft.location.trim(),
			image: draft.image.trim(),
			pastProjects: yarn?.pastProjects ?? [],
		};
		update((lists) => ({ ...lists, yarns: putItem(lists.yarns, saved) }));
		forget();
		openSheet({ kind: "yarn", mode: "view", id: saved.id });
	};

	return (
		<form
			onSubmit={(event) => {
				event.preventDefault();
				save();
			}}
		>
			<div className="hero" style={{ "--yarn": draft.colorHex }}>
				<Ball yarn={draft} awake />
				<label className="color">
					<input
						type="color"
						value={draft.colorHex}
						onChange={(event) => change({ colorHex: event.target.value })}
					/>
					Pick its color
				</label>
			</div>
			<h2>{yarn ? `Edit ${yarn.name}` : "Add yarn"}</h2>
			{restored && <p className="note">These are your unsaved changes from earlier.</p>}
			<div className="fields">
				<Field
					label="Yarn name"
					wide
					required
					value={draft.name}
					onChange={(name) => change({ name })}
				/>
				<Field
					label="Brand"
					value={draft.brand}
					onChange={(brand) => change({ brand })}
					suggestions={used(state.yarns.map((item) => item.brand))}
				/>
				<Field label="Colorway" value={draft.color} onChange={(color) => change({ color })} />
				<Choice
					legend="Weight"
					options={WEIGHT_OPTIONS}
					value={draft.weight}
					onChange={(weight) => change({ weight })}
				/>
				<ChooseMany
					legend="Fiber"
					options={used([...state.fibers, ...draft.fibers]).map((fiber) => ({
						value: fiber,
						label: fiber,
					}))}
					values={draft.fibers}
					onChange={(fibers) => change({ fibers })}
				/>
				<Field
					label="Other fibers, with commas between"
					wide
					value={draft.moreFibers}
					onChange={(moreFibers) => change({ moreFibers })}
				/>
				<Field
					label="Composition"
					wide
					placeholder="75% merino wool, 25% nylon"
					value={draft.comp}
					onChange={(comp) => change({ comp })}
				/>
				<div className="thirds wide">
					<Field
						label="Skeins"
						type="number"
						min="0"
						step="any"
						value={draft.qty}
						onChange={(qty) => change({ qty })}
					/>
					<Field
						label="Yards per skein"
						type="number"
						min="0"
						step="any"
						value={draft.yards}
						onChange={(yards) => change({ yards })}
					/>
					<Field
						label="Grams per skein"
						type="number"
						min="0"
						step="any"
						value={draft.grams}
						onChange={(grams) => change({ grams })}
					/>
				</div>
				<Field
					label="Location or bin"
					wide
					value={draft.location}
					onChange={(location) => change({ location })}
					suggestions={used(state.yarns.map((item) => item.location))}
				/>
				<Field
					label="Photo link"
					wide
					placeholder="https://…"
					value={draft.image}
					onChange={(image) => change({ image })}
				/>
			</div>
			<div className="actions">
				<button type="submit" className="button">
					Save yarn
				</button>
				<button type="button" className="button quiet" onClick={reset}>
					{yarn ? "Reset" : "Clear"}
				</button>
			</div>
		</form>
	);
}
