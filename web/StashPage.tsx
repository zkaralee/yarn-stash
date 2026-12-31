import { memo, useMemo, useState } from "react";
import type { Dispatch, SetStateAction } from "react";

import { Ball } from "./Ball.tsx";
import { useApp } from "./context.ts";
import { colorOf, filterYarns, isFinished, NO_FILTERS, WEIGHTS, wipsUsing } from "./model.ts";
import type { Filters, Yarn } from "./model.ts";
import { Portrait } from "./Portrait.tsx";
import { openSheet } from "./router.ts";
import { SORTS } from "./sorting.ts";

const addYarn = () => openSheet({ kind: "yarn", mode: "new" });

const LAYOUTS = ["Balls", "List"] as const;
/** How the stash is being looked at: what is shown, in what order, and how. */
export type Look = { filters: Filters; sort: string; layout: (typeof LAYOUTS)[number] };
export const FIRST_LOOK: Look = { filters: NO_FILTERS, sort: "As added", layout: "Balls" };

type Props = { look: Look; setLook: Dispatch<SetStateAction<Look>> };

export function StashPage({ look, setLook }: Props) {
	const { state } = useApp();
	const { yarns, wips } = state;
	const { filters, sort, layout } = look;
	const [open, setOpen] = useState(false);

	const brands = useMemo(
		() =>
			[...new Set(yarns.map((yarn) => yarn.brand.trim()).filter(Boolean))].toSorted((a, b) =>
				a.localeCompare(b),
			),
		[yarns],
	);
	const awake = useMemo(() => {
		const current = wips.filter((wip) => !isFinished(wip));
		return new Set(yarns.filter((yarn) => wipsUsing(yarn, current).length > 0));
	}, [yarns, wips]);
	const shown = useMemo(() => {
		const matching = filterYarns(yarns, filters);
		return SORTS.find((option) => option.name === sort)?.sort(matching) ?? matching;
	}, [yarns, filters, sort]);

	const skeins = countSkeins(shown);
	const allSkeins = countSkeins(yarns);
	const yards = shown.reduce((sum, yarn) => sum + yarn.qty * yarn.yards, 0);
	const filtering = Object.values(filters).some(Boolean);
	const picked = [filters.brand, filters.fiber, filters.weight].filter(Boolean).length;
	const set = (change: Partial<Filters>) =>
		setLook((now) => ({ ...now, filters: { ...now.filters, ...change } }));
	const Item = layout === "List" ? YarnLine : YarnTile;

	return (
		<>
			<div className="page-head">
				<p className="count">
					<strong>{shown.length}</strong>
					{filtering ? ` of ${yarns.length} yarns, ` : shown.length === 1 ? " yarn, " : " yarns, "}
					<strong>{skeins.toLocaleString()}</strong>
					{filtering && ` of ${allSkeins.toLocaleString()}`}
					{(filtering ? allSkeins : skeins) === 1 ? " skein, " : " skeins, "}
					<strong>{yards.toLocaleString()}</strong> yards
				</p>
				<button type="button" className="button add" onClick={addYarn}>
					Add yarn
				</button>
			</div>
			<search className={open ? "toolbar unfolded" : "toolbar"}>
				<input
					type="search"
					aria-label="Search yarn"
					placeholder="Search name, brand, color…"
					value={filters.search}
					onChange={(event) => set({ search: event.target.value })}
				/>
				{/* Only phones hide the rest behind this. */}
				<button
					type="button"
					className={picked > 0 ? "button quiet more on" : "button quiet more"}
					aria-expanded={open}
					onClick={() => setOpen(!open)}
				>
					{picked > 0 ? `Filters (${picked})` : "Filters"}
				</button>
				<Pick
					all="All brands"
					options={brands}
					value={filters.brand}
					onChange={(brand) => set({ brand })}
				/>
				<Pick
					all="All fibers"
					options={state.fibers}
					value={filters.fiber}
					onChange={(fiber) => set({ fiber })}
				/>
				<Pick
					all="All weights"
					options={WEIGHTS}
					value={filters.weight}
					onChange={(weight) => set({ weight })}
				/>
				<label className="sort">
					<span>Sort</span>
					<select
						value={sort}
						onChange={(event) => {
							const { value } = event.target;
							setLook((now) => ({ ...now, sort: value }));
						}}
					>
						{SORTS.map(({ name }) => (
							<option key={name}>{name}</option>
						))}
					</select>
				</label>
				<fieldset className="layouts" aria-label="Show as">
					{LAYOUTS.map((name) => (
						<label key={name} className="chip">
							<input
								type="radio"
								name="layout"
								checked={name === layout}
								onChange={() => setLook((now) => ({ ...now, layout: name }))}
							/>
							{name}
						</label>
					))}
				</fieldset>
			</search>
			{shown.length > 0 ? (
				<ul className={layout === "List" ? "lines" : "yarns"}>
					{shown.map((yarn) => (
						<Item key={yarn.id} yarn={yarn} awake={awake.has(yarn)} />
					))}
				</ul>
			) : (
				<div className="empty">
					<Ball yarn={{ colorHex: "#e8759d", weight: "Bulky" }} />
					{yarns.length > 0 ? (
						<>
							<h2>No yarn matches</h2>
							<button type="button" className="button" onClick={() => set(NO_FILTERS)}>
								Show all yarn
							</button>
						</>
					) : (
						<>
							<h2>Your stash is empty</h2>
							<button type="button" className="button" onClick={addYarn}>
								Add your first yarn
							</button>
						</>
					)}
				</div>
			)}
		</>
	);
}

const countSkeins = (yarns: Array<Yarn>): number => yarns.reduce((sum, yarn) => sum + yarn.qty, 0);

type PickProps = {
	all: string;
	options: Array<string>;
	value: string;
	onChange: (value: string) => void;
};

function Pick({ all, options, value, onChange }: PickProps) {
	return (
		<select
			aria-label={all}
			className={value ? "on" : ""}
			value={value}
			onChange={(event) => onChange(event.target.value)}
		>
			<option value="">{all}</option>
			{/* A brand can go away while it is picked. Keep showing what is filtering the list. */}
			{(value && !options.includes(value) ? [...options, value] : options).map((option) => (
				<option key={option}>{option}</option>
			))}
		</select>
	);
}

/** "3 skeins, 600 yards" */
const amount = ({ qty, yards }: Yarn): string =>
	[
		`${qty.toLocaleString()} ${qty === 1 ? "skein" : "skeins"}`,
		qty * yards > 0 && `${(qty * yards).toLocaleString()} yards`,
	]
		.filter(Boolean)
		.join(", ");

/** What one skein holds. The amount already says the yards of a single one. */
const perSkein = ({ qty, yards, grams }: Yarn): string => {
	const holds = [
		qty !== 1 && yards > 0 && `${yards.toLocaleString()} yards`,
		grams > 0 && `${grams.toLocaleString()} g`,
	].filter(Boolean);
	return holds.length > 0 ? `${holds.join(", ")}${qty === 1 ? "" : " each"}` : "";
};

type ItemProps = { yarn: Yarn; awake: boolean };

const YarnTile = memo(function YarnTile({ yarn, awake }: ItemProps) {
	return (
		<li>
			<button
				type="button"
				className="tile"
				style={{ "--yarn": colorOf(yarn) }}
				onClick={() => openSheet({ kind: "yarn", mode: "view", id: yarn.id })}
			>
				<span className="nook" data-ball={yarn.id}>
					<Portrait yarn={yarn} awake={awake} alt="" />
				</span>
				<strong>{yarn.name}</strong>
				{yarn.color && <span className="color-name">{yarn.color}</span>}
				<span className="soft">{yarn.brand}</span>
				<span className="soft">{yarn.weight}</span>
				<span className="soft">{amount(yarn)}</span>
				{yarn.location && <span className="soft">In {yarn.location}</span>}
			</button>
		</li>
	);
});

/** The same yarn in one line, with every detail, for comparing many at once. */
const YarnLine = memo(function YarnLine({ yarn, awake }: ItemProps) {
	return (
		<li>
			<button
				type="button"
				className="line"
				style={{ "--yarn": colorOf(yarn) }}
				onClick={() => openSheet({ kind: "yarn", mode: "view", id: yarn.id })}
			>
				<span className="nook" data-ball={yarn.id}>
					<Portrait yarn={yarn} awake={awake} alt="" />
				</span>
				<span>
					<strong>{yarn.name}</strong>
					<span className="soft">{[yarn.color, yarn.brand].filter(Boolean).join(" by ")}</span>
				</span>
				<span>
					<span>{yarn.weight}</span>
					<span className="soft">{yarn.comp || yarn.fiber}</span>
				</span>
				<span>
					<span>{amount(yarn)}</span>
					<span className="soft">{perSkein(yarn)}</span>
				</span>
				<span className="soft">{yarn.location && `In ${yarn.location}`}</span>
			</button>
		</li>
	);
});
