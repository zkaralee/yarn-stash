import { useApp } from "./context.ts";
import { Fabric, linkedYarns } from "./Fabric.tsx";
import { needleSize, STATUSES } from "./model.ts";
import type { Wip } from "./model.ts";
import { openSheet } from "./router.ts";

const addProject = () => openSheet({ kind: "project", mode: "new" });

export function ProjectsPage() {
	const { state } = useApp();
	const { wips } = state;
	// Statuses from an imported file that aren't ours get their own group at the end.
	const statuses = [...new Set([...STATUSES, ...wips.map((wip) => wip.status)])];
	return (
		<>
			<div className="page-head">
				<p className="count">
					<strong>{wips.filter((wip) => wip.status === "In progress").length}</strong> on the
					needles, <strong>{wips.length}</strong> in all
				</p>
				<button type="button" className="button add" onClick={addProject}>
					Add project
				</button>
			</div>
			{wips.length === 0 && (
				<div className="empty">
					<Fabric progress={30} yarns={[]} />
					<h2>Nothing on the needles</h2>
					<button type="button" className="button" onClick={addProject}>
						Add your first project
					</button>
				</div>
			)}
			{statuses.map((status) => {
				const group = wips.filter((wip) => wip.status === status);
				return (
					group.length > 0 && (
						<section key={status} className="group">
							<h2>{status}</h2>
							<ul className="projects">
								{group.map((wip) => (
									<li key={wip.id}>
										<ProjectTile wip={wip} />
									</li>
								))}
							</ul>
						</section>
					)
				);
			})}
		</>
	);
}

function ProjectTile({ wip }: { wip: Wip }) {
	const { state } = useApp();
	return (
		<button
			type="button"
			className="project"
			onClick={() => openSheet({ kind: "project", mode: "view", id: wip.id })}
		>
			<Fabric progress={wip.progress} yarns={linkedYarns(wip, state.yarns)} />
			<span className="project-name">
				<strong>{wip.name}</strong>
				<span>{wip.progress}%</span>
			</span>
			{wip.tool && <span className="soft">{needleSize(wip.tool)}</span>}
		</button>
	);
}
