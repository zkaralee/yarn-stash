// The shapes of a yarn and a project, and the rules for reading them.
// Anyone can write to the API and any file can be imported, so everything that comes
// from outside goes through parseYarns or parseWips. Past them, fields are always there.

export type Yarn = {
	id: string;
	name: string;
	brand: string;
	color: string;
	colorHex: string;
	weight: string;
	fiber: string;
	comp: string;
	qty: number;
	yards: number;
	grams: number;
	location: string;
	image: string;
	pastProjects: Array<string>;
};

export type Wip = {
	id: string;
	name: string;
	yarn: string;
	tool: string;
	status: string;
	progress: number;
	notes: string;
	yarnIds: Array<string>;
};

export type Lists = { yarns: Array<Yarn>; wips: Array<Wip> };

/** Thinnest to thickest. */
export const WEIGHTS = ["Lace", "Fingering", "DK", "Worsted", "Bulky", "Super Bulky"];
export const STATUSES = ["In progress", "Paused", "Finished"];
export const BASE_FIBERS = [
	"Wool",
	"Merino Wool",
	"Mercerized Wool",
	"Cashmere",
	"Nylon",
	"Acrylic",
	"Cotton",
	"Alpaca",
	"Blend",
	"Other",
];
export const DEFAULT_COLOR = "#cccccc";

/** The fields an item may carry, before they are checked. */
type Raw = {
	id?: unknown;
	name?: unknown;
	brand?: unknown;
	color?: unknown;
	colorHex?: unknown;
	weight?: unknown;
	fiber?: unknown;
	comp?: unknown;
	qty?: unknown;
	yards?: unknown;
	grams?: unknown;
	location?: unknown;
	image?: unknown;
	pastProjects?: unknown;
	yarn?: unknown;
	tool?: unknown;
	status?: unknown;
	progress?: unknown;
	notes?: unknown;
	yarnIds?: unknown;
};

const text = (value: unknown): string =>
	typeof value === "string" || typeof value === "number" ? String(value) : "";
const count = (value: unknown): number => {
	const number = Number(value);
	return Number.isFinite(number) && number > 0 ? number : 0;
};
const texts = (value: unknown): Array<string> =>
	Array.isArray(value) ? value.map(text).filter(Boolean) : [];

/** The Worker refuses ids with markup in them, and ids over 200 characters. */
const safeId = (value: unknown, index: number): string =>
	(text(value) || `item-${index}`).replaceAll(/['"<>&\\]/g, "_").slice(0, 200);

// Spreading the raw item first keeps fields this version doesn't know, and keeps the
// order of the keys, so an item that needed no repair serializes to the same JSON.
function parseList<T>(list: unknown, read: (raw: Raw, id: string) => T): Array<T> {
	const seen = new Set<string>();
	return (Array.isArray(list) ? list : [])
		.filter((raw): raw is Raw => typeof raw === "object" && raw !== null && !Array.isArray(raw))
		.map((raw, index) => {
			const wanted = safeId(raw.id, index);
			let id = wanted;
			for (let copy = 2; seen.has(id); copy += 1) {
				id = `${wanted.slice(0, 190)}-${copy}`;
			}
			seen.add(id);
			return read(raw, id);
		});
}

export const parseYarns = (list: unknown): Array<Yarn> =>
	parseList(list, (raw, id) => ({
		...raw,
		id,
		name: text(raw.name),
		brand: text(raw.brand),
		color: text(raw.color),
		colorHex: text(raw.colorHex),
		weight: text(raw.weight),
		fiber: text(raw.fiber),
		comp: text(raw.comp),
		qty: count(raw.qty),
		yards: count(raw.yards),
		grams: count(raw.grams),
		location: text(raw.location),
		image: text(raw.image),
		pastProjects: texts(raw.pastProjects),
	}));

export const parseWips = (list: unknown): Array<Wip> =>
	parseList(list, (raw, id) => ({
		...raw,
		id,
		name: text(raw.name),
		yarn: text(raw.yarn),
		tool: text(raw.tool),
		status: text(raw.status) || "In progress",
		progress: Math.min(100, count(raw.progress)),
		notes: text(raw.notes),
		yarnIds: texts(raw.yarnIds),
	}));

const titleCase = (value: string): string =>
	value
		.trim()
		.toLowerCase()
		.replaceAll(/(?:^|[\s-])\S/g, (match) => match.toUpperCase());

/** "merino wool, nylon" as ["Merino Wool", "Nylon"]. */
export const listFibers = (value: string): Array<string> =>
	value.split(",").map(titleCase).filter(Boolean);

/** The fibers named in a composition such as "75% superwash wool, 25% nylon". */
const compFibers = (comp: string): Array<string> =>
	comp
		.replaceAll(/\d+(?:\.\d+)?\s*%/g, ",")
		.split(/[,/+&;]|\band\b/i)
		.map((part) =>
			part
				.replaceAll(
					/\b(?:superwash|superfine|extrafine|extra fine|fine|pure|virgin|organic)\b/gi,
					"",
				)
				.replaceAll(/\s+/g, " "),
		)
		.map(titleCase)
		.filter(Boolean);

export const fibersOf = (yarn: Yarn): Array<string> => [
	...new Set([...listFibers(yarn.fiber), ...compFibers(yarn.comp)]),
];

/** A color that is safe to put in a style. */
export const colorOf = (yarn: Pick<Yarn, "colorHex">): string =>
	/^#[\da-f]{6}$/i.test(yarn.colorHex.trim()) ? yarn.colorHex.trim() : DEFAULT_COLOR;

/** "4.5mm" out of "4.5 mm knitting needles, size 2". */
export const needleSize = (tool: string): string =>
	tool.match(/\d+(?:\.\d+)?\s*mm/i)?.[0].replaceAll(/\s+/g, "") ?? tool;

export const isFinished = (wip: Wip): boolean => wip.status === "Finished";

/** Projects that link the yarn, or name it and its color in their yarn text. */
export function wipsUsing(yarn: Yarn, wips: Array<Wip>): Array<Wip> {
	const name = yarn.name.trim().toLowerCase();
	const color = yarn.color.trim().toLowerCase();
	return wips.filter((wip) => {
		const mentioned = wip.yarn.toLowerCase();
		return (
			wip.yarnIds.includes(yarn.id) ||
			(name !== "" && mentioned.includes(name) && mentioned.includes(color))
		);
	});
}

export type Filters = { search: string; brand: string; fiber: string; weight: string };
export const NO_FILTERS: Filters = { search: "", brand: "", fiber: "", weight: "" };

export function filterYarns(yarns: Array<Yarn>, filters: Filters): Array<Yarn> {
	const search = filters.search.trim().toLowerCase();
	return yarns.filter(
		(yarn) =>
			(!filters.brand || yarn.brand.trim() === filters.brand) &&
			(!filters.fiber || fibersOf(yarn).includes(filters.fiber)) &&
			(!filters.weight || yarn.weight === filters.weight) &&
			`${yarn.name} ${yarn.brand} ${yarn.color} ${yarn.comp}`.toLowerCase().includes(search),
	);
}
