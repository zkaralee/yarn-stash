import { memo, useMemo, useState } from "react";

import { Ball } from "./Ball.tsx";
import { useApp } from "./context.ts";
import { colorOf, filterYarns, isFinished, NO_FILTERS, WEIGHTS, wipsUsing } from "./model.ts";
import type { Filters, Yarn } from "./model.ts";
import { openSheet } from "./router.ts";
import { SORTS } from "./sorting.ts";

const addYarn = () => openSheet({ kind: "yarn", mode: "new" });

export function StashPage() {
	const { state } = useApp();
	const { yarns, wips } = state;
	const [filters, setFilters] = useState<Filters>(NO_FILTERS);
	const [sort, setSort] = useState("As added");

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

	const skeins = shown.reduce((sum, yarn) => sum + yarn.qty, 0);
	const yards = shown.reduce((sum, yarn) => sum + yarn.qty * yarn.yards, 0);
	const filtering = Object.values(filters).some(Boolean);
	const set = (change: Partial<Filters>) => setFilters((now) => ({ ...now, ...change }));

	return (
		<>
			<div className="page-head">
				<p className="count">
					<strong>{shown.length}</strong>
					{filtering ? ` of ${yarns.length} yarns, ` : shown.length === 1 ? " yarn, " : " yarns, "}
					<strong>{skeins.toLocaleString()}</strong>
					{skeins === 1 ? " skein, " : " skeins, "}
					<strong>{yards.toLocaleString()}</strong> yards
				</p>
				<button type="button" className="button add" onClick={addYarn}>
					Add yarn
				</button>
			</div>
			<search className="toolbar">
				<input
					type="search"
					aria-label="Search yarn"
					placeholder="Search name, brand, color…"
					value={filters.search}
					onChange={(event) => set({ search: event.target.value })}
				/>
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
					<select value={sort} onChange={(event) => setSort(event.target.value)}>
						{SORTS.map(({ name }) => (
							<option key={name}>{name}</option>
						))}
					</select>
				</label>
			</search>
			{shown.length > 0 ? (
				<ul className="yarns">
					{shown.map((yarn) => (
						<YarnTile key={yarn.id} yarn={yarn} awake={awake.has(yarn)} />
					))}
				</ul>
			) : (
				<div className="empty">
					<Ball yarn={{ colorHex: "#e8759d", weight: "Bulky" }} />
					{yarns.length > 0 ? (
						<>
							<h2>No yarn matches</h2>
							<button type="button" className="button" onClick={() => setFilters(NO_FILTERS)}>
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

const YarnTile = memo(function YarnTile({ yarn, awake }: { yarn: Yarn; awake: boolean }) {
	return (
		<li>
			<button
				type="button"
				className="tile"
				style={{ "--yarn": colorOf(yarn) }}
				onClick={() => openSheet({ kind: "yarn", mode: "view", id: yarn.id })}
			>
				<span className="nook" data-ball={yarn.id}>
					{yarn.image && <img src={yarn.image} alt="" loading="lazy" />}
					<Ball yarn={yarn} awake={awake} className={yarn.image ? "small" : ""} />
				</span>
				<strong>{yarn.name}</strong>
				{yarn.color && <span className="color-name">{yarn.color}</span>}
				<span className="soft">{yarn.brand}</span>
				<span className="soft">
					{[yarn.weight, `${yarn.qty} ${yarn.qty === 1 ? "skein" : "skeins"}`]
						.filter(Boolean)
						.join(", ")}
				</span>
				{yarn.location && <span className="soft">In {yarn.location}</span>}
			</button>
		</li>
	);
});
