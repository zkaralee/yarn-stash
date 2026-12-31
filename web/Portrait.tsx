import { useState } from "react";

import { Ball } from "./Ball.tsx";
import type { Yarn } from "./model.ts";

type Props = {
	yarn: Pick<Yarn, "image" | "colorHex" | "weight">;
	awake: boolean;
	alt: string;
	explain?: boolean;
};

/** The yarn's photo with its ball in the corner, or just the ball if no photo loads. */
export function Portrait({ yarn, awake, alt, explain = false }: Props) {
	// The link that failed, so that a corrected one gets its own try.
	const [broken, setBroken] = useState("");
	const failed = yarn.image !== "" && yarn.image === broken;
	const hasPhoto = yarn.image !== "" && !failed;
	return (
		<>
			{hasPhoto && (
				<img src={yarn.image} alt={alt} loading="lazy" onError={() => setBroken(yarn.image)} />
			)}
			<Ball yarn={yarn} awake={awake} className={hasPhoto ? "small" : ""} />
			{failed && explain && (
				<p className="photo-note">This photo didn’t load. Edit the yarn to choose another.</p>
			)}
		</>
	);
}
