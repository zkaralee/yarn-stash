import { useId } from "react";

const SHADES = ["Pale", "Light", "Medium", "Deep", "Dark"];
/** Each color family from pale to dark. */
const FAMILIES: Array<{ name: string; shades: Array<string> }> = [
	{ name: "pink", shades: ["#fbdde6", "#f4b3c6", "#e8759d", "#c23a6b", "#7d1f45"] },
	{ name: "red", shades: ["#f8d3cf", "#ee9a94", "#d94a4a", "#a81e2d", "#661320"] },
	{ name: "orange", shades: ["#fde0c8", "#f9b98a", "#f28436", "#c55a17", "#7b370f"] },
	{ name: "yellow", shades: ["#fdf3c4", "#f9e07c", "#efbf2f", "#c1912b", "#7a5a17"] },
	{ name: "green", shades: ["#dcebcf", "#b3d199", "#7fa84f", "#4e7a34", "#2b4a22"] },
	{ name: "teal", shades: ["#d0ede8", "#95d3ca", "#46a89d", "#1f7570", "#124544"] },
	{ name: "blue", shades: ["#d5e6f7", "#9cc4ea", "#4f8fd0", "#2559a3", "#162f63"] },
	{ name: "purple", shades: ["#e7dcf5", "#c5abe3", "#9168c0", "#633a94", "#3a2059"] },
	{ name: "brown", shades: ["#f0e4d3", "#d3b78d", "#a67c52", "#74502f", "#432c1b"] },
	{ name: "gray", shades: ["#ffffff", "#d6d3d0", "#9c958c", "#5c5855", "#1f1d1e"] },
];

// Laid out in rows of one shade, so each family is a column.
const SWATCHES = SHADES.flatMap((shade, row) =>
	FAMILIES.map(({ name, shades }) => ({ name: `${shade} ${name}`, hex: shades[row] })),
);

type Props = { value: string; onChange: (hex: string) => void };

/** Colors to tap, and the browser's own picker for an exact one. */
export function ColorGrid({ value, onChange }: Props) {
	const group = useId();
	return (
		<fieldset className="colors wide">
			<legend>Color</legend>
			<div className="swatches">
				{SWATCHES.map(({ name, hex }) => (
					<input
						key={hex}
						type="radio"
						name={group}
						aria-label={name}
						title={name}
						style={{ "--yarn": hex }}
						checked={hex === value.toLowerCase()}
						onChange={() => onChange(hex)}
					/>
				))}
			</div>
			<label className="any-color">
				<input type="color" value={value} onChange={(event) => onChange(event.target.value)} />
				Pick any other color
			</label>
		</fieldset>
	);
}
