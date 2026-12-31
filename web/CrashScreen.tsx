import { Component } from "react";
import type { ReactNode } from "react";

/** Keeps a bug in one screen from leaving a blank page. */
export class CrashScreen extends Component<{ children: ReactNode }, { crashed: boolean }> {
	override state = { crashed: false };

	static getDerivedStateFromError(): { crashed: boolean } {
		return { crashed: true };
	}

	override render(): ReactNode {
		if (!this.state.crashed) {
			return this.props.children;
		}
		return (
			<div className="fullscreen" role="alert">
				<h1>This page got tangled</h1>
				<p>Your yarn is still saved. Reload to pick it back up.</p>
				<a className="button" href="/">
					Reload
				</a>
			</div>
		);
	}
}
