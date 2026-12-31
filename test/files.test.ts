import { strFromU8, unzipSync } from "fflate";
import { describe, expect, it } from "vite-plus/test";

import { addImported, backupJson, excelFile, readBackup } from "../web/files.ts";
import { parseWips, parseYarns } from "../web/model.ts";
import type { Lists } from "../web/model.ts";

const lists: Lists = {
	yarns: parseYarns([
		{
			id: "y1",
			name: "Mechita",
			brand: "Malabrigo",
			color: "Natural",
			colorHex: "#e8e0d3",
			weight: "Fingering",
			fiber: "Merino Wool",
			comp: "100% superwash merino wool",
			qty: 2,
			yards: 420,
			grams: 100,
			location: "Blue <bin> & shelf",
			image: `data:image/jpeg;base64,${"A".repeat(400_000)}`,
			pastProjects: ["Hat", "Socks"],
		},
		{ id: "y2", name: "=1+1", location: "z".repeat(40_000), image: "https://example.com/a.jpg" },
	]),
	wips: parseWips([
		{
			id: "w1",
			name: "Shawl",
			status: "Paused",
			progress: 45,
			tool: "4.5 mm circular needles",
			yarn: "the natural one",
			yarnIds: ["y1", "gone"],
			notes: "Row 12",
		},
	]),
};

const unescape = (xml: string) =>
	xml.replaceAll("&lt;", "<").replaceAll("&gt;", ">").replaceAll("&amp;", "&");

/** Each sheet as rows of values, read back out of the zipped XML. */
async function workbook(data: Lists) {
	const zip = unzipSync(new Uint8Array(await (await excelFile(data)).arrayBuffer()));
	const file = (path: string) => strFromU8(zip[path]);
	const strings = [...file("xl/sharedStrings.xml").matchAll(/<t[^>]*>([\s\S]*?)<\/t>/g)].map(
		(match) => unescape(match[1]),
	);
	const sheet = (number: number) => {
		const xml = file(`xl/worksheets/sheet${number}.xml`);
		const rows = [...xml.matchAll(/<row[^>]*>([\s\S]*?)<\/row>/g)].map(([, row]) => {
			const cells = new Map<string, string | number>();
			for (const [, column, attributes, value] of row.matchAll(
				/<c r="([A-Z]+)\d+"([^>]*?)(?:\/>|>[\s\S]*?<v>([\s\S]*?)<\/v><\/c>)/g,
			)) {
				cells.set(column, attributes.includes('t="s"') ? strings[Number(value)] : Number(value));
			}
			return cells;
		});
		const [header, ...body] = rows;
		return {
			xml,
			header: [...header.values()],
			rows: body.map((cells) =>
				Object.fromEntries([...header].map(([column, title]) => [title, cells.get(column)])),
			),
		};
	};
	return { file, sheet };
}

describe("Excel", () => {
	it("saves the projects and their progress beside the yarns", async () => {
		const book = await workbook(lists);
		expect(book.file("xl/workbook.xml")).toMatch(/name="Yarns"[\s\S]*name="Projects"/);

		const projects = book.sheet(2);
		expect(projects.rows).toEqual([
			{
				Project: "Shawl",
				Status: "Paused",
				Progress: 0.45,
				"Needle / hook": "4.5 mm circular needles",
				Yarn: "the natural one",
				"Stash yarns": "Malabrigo Mechita in Natural",
				Notes: "Row 12",
			},
		]);
		// Excel's built-in number format 9 is 0%.
		expect(book.file("xl/styles.xml")).toMatch(/numFmtId="9"/);

		const yarns = book.sheet(1);
		expect(yarns.rows[0]).toMatchObject({
			Name: "Mechita",
			Skeins: 2,
			"Yards per skein": 420,
			"Total yards": 840,
			"Grams per skein": 100,
			Location: "Blue <bin> & shelf",
			"Used in": "Shawl",
			"Past projects": "Hat, Socks",
			Image: "Photo saved in the app",
		});
		for (const sheet of [yarns, projects]) {
			expect(sheet.xml).toMatch(/<pane [^>]*ySplit="1"/);
		}
		expect(book.file("xl/styles.xml")).toContain("<b/>");
	});

	it("keeps text as text and within a cell's limit", async () => {
		const { rows, xml } = (await workbook(lists)).sheet(1);
		expect(rows[1].Name).toBe("=1+1");
		expect(xml).not.toContain("<f>");
		expect(rows[1].Location).toBe("z".repeat(32_767));
		expect(rows[1].Image).toBe("https://example.com/a.jpg");
	});

	it("makes a file from empty lists", async () => {
		const book = await workbook({ yarns: [], wips: [] });
		expect(book.sheet(1).header).toContain("Total yards");
		expect(book.sheet(2).header).toContain("Progress");
		expect(book.sheet(2).rows).toEqual([]);
	});
});

describe("import", () => {
	it("reads this app's backup back unchanged", () => {
		const photos = { "/photos/ab": "data:image/jpeg;base64,/9j/" };
		expect(readBackup(backupJson(lists, photos))).toEqual({ ...lists, photos });
		const bare = { yarns: parseYarns([{ id: "a", name: "n" }]), wips: [] };
		expect(readBackup(backupJson(bare))).toEqual({ ...bare, photos: {} });
	});

	it("reads the old export and a single yarn", () => {
		const old = readBackup(`\uFEFF[{"name":"A","composition":"wool","qty":"2"},{"qty":1},null]`);
		expect(old.wips).toEqual([]);
		expect(old.yarns).toHaveLength(1);
		expect(old.yarns[0]).toMatchObject({ comp: "wool", qty: 2, colorHex: "#cccccc" });
		expect(old.yarns[0]).not.toHaveProperty("composition");
		expect(readBackup(`{"name":"B"}`).yarns).toMatchObject([{ name: "B" }]);
		expect(readBackup("[]")).toEqual({ yarns: [], wips: [], photos: {} });
	});

	it.each(["not json", "5", "null", "{}", `{"yarns":{}}`, "[1,2]"])("refuses %s", (file) => {
		expect(() => readBackup(file)).toThrow(/That file/);
	});

	it("adds nothing when a backup is imported into itself", () => {
		const again = addImported(lists, readBackup(backupJson(lists)));
		expect(again.yarns).toBe(lists.yarns);
		expect(again.wips).toBe(lists.wips);
	});

	it("copies a clashing item without overwriting, and takes its projects along", () => {
		const file: Lists = {
			yarns: parseYarns([{ id: "y1", name: "Different" }]),
			wips: parseWips([{ id: "w1", name: "Other", yarnIds: ["y1"] }]),
		};
		const once = addImported(lists, file);
		expect(once.yarns.slice(0, 2)).toEqual(lists.yarns);
		expect(once.yarns[2]).toMatchObject({ id: "y1-2", name: "Different" });
		expect(once.wips[0]).toBe(lists.wips[0]);
		expect(once.wips[1]).toMatchObject({ id: "w1-2", yarnIds: ["y1-2"] });
		const twice = addImported(once, file);
		expect(twice.yarns).toBe(once.yarns);
		expect(twice.wips).toBe(once.wips);
	});
});
