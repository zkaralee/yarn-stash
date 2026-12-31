import { useId } from "react";

import { colorOf, WEIGHTS } from "./model.ts";
import type { Yarn } from "./model.ts";

/** Gap between strands, so thicker yarn is wound in fewer, fatter strands. */
const GAPS = [5, 6.5, 8.5, 11, 14, 18];
const DEFAULT_GAP = 9;

function isDark(hex: string): boolean {
	const channel = (start: number) => Number.parseInt(hex.slice(start, start + 2), 16);
	return channel(1) * 0.299 + channel(3) * 0.587 + channel(5) * 0.114 < 120;
}

const CENTER = 60;
const RADIUS = 48;

/** Strands wound around the ball in one direction. */
function Winding({ gap, turn }: { gap: number; turn: number }) {
	const strands = [];
	for (let height = gap / 2; height < RADIUS; height += gap) {
		strands.push(<ellipse key={height} cx={CENTER} cy={CENTER} rx={RADIUS + 6} ry={height} />);
	}
	return <g transform={`rotate(${turn} ${CENTER} ${CENTER})`}>{strands}</g>;
}

type Props = {
	yarn: Pick<Yarn, "colorHex" | "weight">;
	/** Awake when a project is using the yarn, otherwise napping. */
	awake?: boolean;
	className?: string;
};

export function Ball({ yarn, awake = false, className = "" }: Props) {
	const id = useId();
	const color = colorOf(yarn);
	const gap = GAPS[WEIGHTS.indexOf(yarn.weight)] ?? DEFAULT_GAP;
	return (
		<svg
			className={`ball ${isDark(color) ? "dark" : ""} ${awake ? "awake" : ""} ${className}`}
			style={{ "--yarn": color }}
			viewBox="0 0 120 120"
			aria-hidden="true"
		>
			<clipPath id={`${id}ball`}>
				<circle cx={CENTER} cy={CENTER} r={RADIUS} />
			</clipPath>
			<clipPath id={`${id}front`}>
				<ellipse cx="50" cy="78" rx="52" ry="33" transform="rotate(14 50 78)" />
			</clipPath>
			<path className="tail" d="M88 97c10 8 16 13 24 8s4-14-3-10-1 14 8 17" />
			<g clipPath={`url(#${id}ball)`}>
				<circle className="wool" cx={CENTER} cy={CENTER} r={RADIUS} />
				<g className="strands">
					<Winding gap={gap} turn={-52} />
				</g>
				<g clipPath={`url(#${id}front)`}>
					<circle className="wool" cx={CENTER} cy={CENTER} r={RADIUS} />
					<g className="strands front">
						<Winding gap={gap} turn={14} />
					</g>
				</g>
				<ellipse className="edge" cx="50" cy="78" rx="52" ry="33" transform="rotate(14 50 78)" />
				<circle className="edge" cx={CENTER} cy={CENTER} r={RADIUS} />
			</g>
			<g className="face">
				<ellipse className="cheek" cx="35" cy="76" rx="6" ry="4" />
				<ellipse className="cheek" cx="77" cy="76" rx="6" ry="4" />
				<path className="asleep" d="M38 67q5 5 10 0M64 67q5 5 10 0" />
				<g className="open">
					<circle cx="43" cy="67" r="4.500" />
					<circle cx="69" cy="67" r="4.500" />
				</g>
				<path d="M51 75q2.500 4 5 0q2.500 4 5 0" />
			</g>
		</svg>
	);
}
