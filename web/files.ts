// What leaves the app and comes back: the JSON backup, the Excel file, and imports.
import type { CellObject, Row } from "write-excel-file/universal";

import { DEFAULT_COLOR, parseWips, parseYarns, wipsUsing } from "./model.ts";
import type { Lists, Wip, Yarn } from "./model.ts";

/** Photos kept in the database, as data: URLs by their address. */
type Photos = Record<string, string>;

/** GET /list with the photos added. scripts/restore.mjs reads it too. */
export const backupJson = ({ yarns, wips }: Lists, photos: Photos = {}): string =>
	JSON.stringify({ yarns, wips, photos }, null, 2);

const CELL_LIMIT = 32_767;

const text = (value: string): CellObject | null =>
	value
		? {
				value: /^(?:data:image|\/photos\/)/i.test(value)
					? "Photo saved in the app"
					: value.slice(0, CELL_LIMIT),
				type: String,
				alignVertical: "top",
			}
		: null;

const number = (value: number, format?: string): CellObject => ({
	value,
	type: Number,
	format,
	alignVertical: "top",
});

type Column<T> = { title: string; width: number; cell: (item: T) => CellObject | null };

function sheet<T>(name: string, columns: Array<Column<T>>, items: Array<T>) {
	const header: Row = columns.map(({ title }) => ({ value: title, fontWeight: "bold" }));
	return {
		sheet: name,
		data: [header, ...items.map((item): Row => columns.map(({ cell }) => cell(item)))],
		columns: columns.map(({ width }) => ({ width })),
		stickyRowsCount: 1,
	};
}

const stashName = ({ brand, name, color }: Yarn): string => {
	const yarn = [brand, name].filter(Boolean).join(" ");
	return color ? `${yarn} in ${color}` : yarn;
};

/** A workbook with the stash on one sheet and the projects and their progress on another. */
export async function excelFile({ yarns, wips }: Lists): Promise<Blob> {
	const { default: writeExcelFile } = await import("write-excel-file/universal");
	const byId = new Map(yarns.map((yarn) => [yarn.id, yarn]));

	const yarnColumns: Array<Column<Yarn>> = [
		{ title: "Name", width: 24, cell: (yarn) => text(yarn.name) },
		{ title: "Brand", width: 20, cell: (yarn) => text(yarn.brand) },
		{ title: "Colorway", width: 20, cell: (yarn) => text(yarn.color) },
		{ title: "Color (hex)", width: 12, cell: (yarn) => text(yarn.colorHex) },
		{ title: "Weight", width: 13, cell: (yarn) => text(yarn.weight) },
		{ title: "Fiber", width: 20, cell: (yarn) => text(yarn.fiber) },
		{ title: "Composition", width: 34, cell: (yarn) => text(yarn.comp) },
		{ title: "Skeins", width: 9, cell: (yarn) => number(yarn.qty) },
		{ title: "Yards per skein", width: 16, cell: (yarn) => number(yarn.yards) },
		{ title: "Total yards", width: 13, cell: (yarn) => number(yarn.qty * yarn.yards) },
		{ title: "Grams per skein", width: 16, cell: (yarn) => number(yarn.grams) },
		{ title: "Location", width: 20, cell: (yarn) => text(yarn.location) },
		{
			title: "Used in",
			width: 30,
			cell: (yarn) =>
				text(
					wipsUsing(yarn, wips)
						.map((wip) => wip.name)
						.join(", "),
				),
		},
		{ title: "Past projects", width: 30, cell: (yarn) => text(yarn.pastProjects.join(", ")) },
		{ title: "Image", width: 30, cell: (yarn) => text(yarn.image) },
	];

	const wipColumns: Array<Column<Wip>> = [
		{ title: "Project", width: 30, cell: (wip) => text(wip.name) },
		{ title: "Status", width: 13, cell: (wip) => text(wip.status) },
		{ title: "Progress", width: 10, cell: (wip) => number(wip.progress / 100, "0%") },
		{ title: "Needle / hook", width: 30, cell: (wip) => text(wip.tool) },
		{ title: "Yarn", width: 30, cell: (wip) => text(wip.yarn) },
		{
			title: "Stash yarns",
			width: 44,
			cell: (wip) =>
				text(
					wip.yarnIds
						.flatMap((id) => {
							const yarn = byId.get(id);
							return yarn ? [stashName(yarn)] : [];
						})
						.join("; "),
				),
		},
		{
			title: "Notes",
			width: 60,
			cell: (wip) => {
				const cell = text(wip.notes);
				return cell && { ...cell, wrap: true };
			},
		},
	];

	return writeExcelFile(
		[sheet("Yarns", yarnColumns, yarns), sheet("Projects", wipColumns, wips)],
		// Workers would only pay off for a far bigger file.
		{ worker: false },
	).toBlob();
}

type Raw = { name?: unknown; comp?: unknown; composition?: unknown; colorHex?: unknown };
type Backup = { yarns?: unknown; wips?: unknown; photos?: unknown };

const isRecord = (value: unknown): value is object =>
	typeof value === "object" && value !== null && !Array.isArray(value);

const isNamed = (value: unknown): value is Raw =>
	isRecord(value) &&
	"name" in value &&
	(typeof value.name === "string" || typeof value.name === "number") &&
	String(value.name).trim() !== "";

/** The field names and defaults the old page's import accepted. */
const fromFile = ({ composition, ...yarn }: Raw): Raw => ({
	...yarn,
	comp: yarn.comp || composition,
	// Only when absent, so that importing this app's own backup changes nothing.
	colorHex: yarn.colorHex ?? DEFAULT_COLOR,
});

/** Reads a backup, the old page's export (a list of yarns), or a single yarn. */
export function readBackup(file: string): Lists & { photos: Photos } {
	let data: unknown;
	try {
		data = JSON.parse(file.replace(/^\uFEFF/, ""));
	} catch {
		throw new Error("That file is not valid JSON.");
	}

	const backup: Backup = isRecord(data) ? data : {};
	let yarns: Array<unknown>;
	let wips: Array<unknown> = [];
	if (Array.isArray(data)) {
		yarns = data;
	} else if (Array.isArray(backup.yarns) || Array.isArray(backup.wips)) {
		yarns = Array.isArray(backup.yarns) ? backup.yarns : [];
		wips = Array.isArray(backup.wips) ? backup.wips : [];
	} else if (isNamed(data)) {
		yarns = [data];
	} else {
		throw new Error("That file is not a yarn stash backup.");
	}

	const lists = {
		yarns: parseYarns(yarns.filter(isNamed).map(fromFile)),
		wips: parseWips(wips.filter(isNamed)),
		photos: Object.fromEntries(
			Object.entries(isRecord(backup.photos) ? backup.photos : {}).filter(
				(entry): entry is [string, string] =>
					typeof entry[1] === "string" && entry[1].startsWith("data:image/"),
			),
		),
	};
	if (lists.yarns.length + lists.wips.length === 0 && yarns.length + wips.length > 0) {
		throw new Error("That file has no yarns or projects with a name.");
	}
	return lists;
}

/** An item's content, whatever its id and the order of its fields. */
const content = (item: object): string =>
	JSON.stringify(
		Object.entries(item)
			.filter(([key]) => key !== "id")
			.sort(([a], [b]) => a.localeCompare(b)),
	);

/**
 * Appends the items that aren't there yet and returns each imported id's final id.
 * A clash gets the first free numbered id, so importing the same file again finds
 * its earlier copy and adds nothing.
 */
function append<T extends { id: string }>(current: Array<T>, imported: Array<T>) {
	const byId = new Map(current.map((item) => [item.id, item]));
	const ids = new Map<string, string>();
	const added: Array<T> = [];
	for (const item of imported) {
		let id = item.id;
		let taken = byId.get(id);
		for (let copy = 2; taken && content(taken) !== content(item); copy += 1) {
			id = `${item.id.slice(0, 180)}-${copy}`;
			taken = byId.get(id);
		}
		ids.set(item.id, id);
		if (!taken) {
			const next = { ...item, id };
			byId.set(id, next);
			added.push(next);
		}
	}
	return { list: added.length > 0 ? [...current, ...added] : current, ids };
}

/** Adds an import to the lists. Nothing already there is changed. */
export function addImported(current: Lists, imported: Lists): Lists {
	const yarns = append(current.yarns, imported.yarns);
	// Projects follow their yarns to any new ids.
	const wips = append(
		current.wips,
		imported.wips.map((wip) => ({
			...wip,
			yarnIds: wip.yarnIds.map((id) => yarns.ids.get(id) ?? id),
		})),
	);
	return { yarns: yarns.list, wips: wips.list };
}
