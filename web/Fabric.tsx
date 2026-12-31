import { useId } from "react";

import { colorOf } from "./model.ts";
import type { Wip, Yarn } from "./model.ts";

// 100 stitches, one for each percent, knitted back and forth from the bottom row up.
const COLUMNS = 20;
const ROWS = 5;
const SIZE = 10;
const NO_YARN = "#e8759d";

/** The stitch's place in the grid, with rows counted from the cast-on edge. */
function place(index: number): { row: number; column: number } {
	const row = Math.floor(index / COLUMNS);
	const along = index % COLUMNS;
	return { row, column: row % 2 === 0 ? along : COLUMNS - 1 - along };
}

/** A project's progress, knitted in stripes of its own yarns. */
export function Fabric({ progress, yarns }: { progress: number; yarns: Array<Yarn> }) {
	const id = useId();
	const colors = yarns.length ? yarns.map(colorOf) : [NO_YARN];
	const done = Math.round(progress);
	const needleRow = Math.min(ROWS, Math.ceil(done / COLUMNS));
	const needleY = (ROWS - needleRow) * SIZE + 7;
	return (
		<svg
			className="fabric"
			viewBox={`-6 0 ${COLUMNS * SIZE + 18} ${ROWS * SIZE + 13}`}
			aria-hidden="true"
		>
			<defs>
				<path
					id={id}
					d="M.4 1.500C1 0 4 1.500 4.800 5.500V11.500C2 10.500.2 7 .4 1.500ZM9.600 1.500C9 0 6 1.500 5.200 5.500V11.500C8 10.500 9.800 7 9.600 1.500Z"
				/>
			</defs>
			{Array.from({ length: COLUMNS * ROWS }, (_, index) => {
				const { row, column } = place(index);
				return (
					<use
						key={index}
						href={`#${id}`}
						x={column * SIZE}
						y={(ROWS - 1 - row) * SIZE + 8}
						className={index < done ? "stitch" : "stitch waiting"}
						style={{ "--yarn": colors[row % colors.length] }}
					/>
				);
			})}
			{done < 100 && (
				<g className="needle">
					<path d={`M-2 ${needleY}H${COLUMNS * SIZE + 5}`} />
					<circle cx={COLUMNS * SIZE + 7} cy={needleY} r="3.500" />
				</g>
			)}
		</svg>
	);
}

export const linkedYarns = (wip: Pick<Wip, "yarnIds">, yarns: Array<Yarn>): Array<Yarn> =>
	wip.yarnIds.flatMap((id) => yarns.find((yarn) => yarn.id === id) ?? []);
