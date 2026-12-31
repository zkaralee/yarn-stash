import { describe, expect, it } from "vite-plus/test";

import {
	colorOf,
	fibersOf,
	filterYarns,
	needleSize,
	NO_FILTERS,
	parseWips,
	parseYarns,
	wipsUsing,
} from "../web/model.ts";

describe("parsing", () => {
	it("fills in missing fields and keeps unknown ones", () => {
		const [yarn] = parseYarns([{ id: "a", name: "Mechita", qty: "2", shop: "local" }]);
		expect(yarn).toMatchObject({ qty: 2, yards: 0, brand: "", pastProjects: [], shop: "local" });
		const [wip] = parseWips([{ id: "w", name: "Hat", progress: 140 }]);
		expect(wip).toMatchObject({ progress: 100, status: "In progress", yarnIds: [] });
	});

	it("gives every item a safe, unique id", () => {
		const ids = parseYarns([{ id: "a" }, { id: "a" }, { id: "<b>" }, {}, null, 5]).map(
			(yarn) => yarn.id,
		);
		expect(ids).toEqual(["a", "a-2", "_b_", "item-3"]);
	});

	it("is unchanged by a second pass", () => {
		const once = parseYarns([{ name: "n", qty: -1 }, { id: "x" }, { id: "x" }]);
		expect(JSON.stringify(parseYarns(once))).toBe(JSON.stringify(once));
	});
});

const [yarn] = parseYarns([
	{
		id: "y",
		name: "Mechita",
		brand: "Malabrigo",
		color: "Natural",
		fiber: "merino wool",
		comp: "75% superwash wool, 25% nylon",
		weight: "Fingering",
	},
]);

const matching = (filters: Partial<typeof NO_FILTERS>) =>
	filterYarns([yarn], { ...NO_FILTERS, ...filters }).length;

describe("reading yarns", () => {
	it("names the fibers", () => {
		expect(fibersOf(yarn)).toEqual(["Merino Wool", "Wool", "Nylon"]);
	});

	it("finds the projects using a yarn", () => {
		const wips = parseWips([
			{ id: "linked", yarnIds: ["y"] },
			{ id: "named", yarn: "mechita in natural" },
			{ id: "other color", yarn: "Mechita in red" },
		]);
		expect(wipsUsing(yarn, wips).map((wip) => wip.id)).toEqual(["linked", "named"]);
	});

	it("filters by search, brand, fiber and weight", () => {
		expect(matching({ search: "malab", fiber: "Nylon", weight: "Fingering" })).toBe(1);
		expect(matching({ brand: "Other" })).toBe(0);
		expect(matching({ search: "cotton" })).toBe(0);
	});

	it("reads a needle size and refuses an unsafe color", () => {
		expect(needleSize("4.5 mm needles, size 7")).toBe("4.5mm");
		expect(needleSize("crochet hook")).toBe("crochet hook");
		expect(colorOf({ colorHex: "#A1b2C3" })).toBe("#A1b2C3");
		expect(colorOf({ colorHex: "red;x:y" })).toBe("#cccccc");
	});
});
