import { colorOf } from "./model.ts";
import type { Yarn } from "./model.ts";

/** Place on the color wheel, with neutrals after every hue, light to dark. */
function hueOf(yarn: Yarn): number {
	const hex = colorOf(yarn);
	const [red = 0, green = 0, blue = 0] = [1, 3, 5].map((start) =>
		Number.parseInt(hex.slice(start, start + 2), 16),
	);
	const most = Math.max(red, green, blue);
	const spread = most - Math.min(red, green, blue);
	if (spread < 28) {
		return 1000 - most;
	}
	if (most === red) {
		return (60 * ((green - blue) / spread) + 360) % 360;
	}
	return most === green ? 60 * ((blue - red) / spread) + 120 : 60 * ((red - green) / spread) + 240;
}

export const SORTS: Array<{ name: string; sort: (yarns: Array<Yarn>) => Array<Yarn> }> = [
	{ name: "As added", sort: (yarns) => yarns },
	{ name: "Name", sort: (yarns) => yarns.toSorted((a, b) => a.name.localeCompare(b.name)) },
	{ name: "Color", sort: (yarns) => yarns.toSorted((a, b) => hueOf(a) - hueOf(b)) },
	{
		name: "Most yards",
		sort: (yarns) => yarns.toSorted((a, b) => b.qty * b.yards - a.qty * a.yards),
	},
];
