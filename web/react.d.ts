import "react";

declare module "react" {
	// Merging needs an interface.
	interface CSSProperties {
		/** The yarn color that the styles tint things with. */
		"--yarn"?: string;
	}
}
