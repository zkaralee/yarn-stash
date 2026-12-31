import { useRef } from "react";

import { useApp } from "./context.ts";
import { addImported, backupJson, excelFile, readBackup } from "./files.ts";
import type { Lists } from "./model.ts";
import { downloadPhotos, restorePhotos } from "./photos.ts";

function download(name: string, content: Blob): void {
	const link = document.createElement("a");
	link.href = URL.createObjectURL(content);
	link.download = name;
	link.click();
	// The browser reads the file after the click, so let go of it later.
	setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
}

const plural = (count: number, one: string, many: string): string =>
	`${count} ${count === 1 ? one : many}`;
const describe = (lists: Lists): string =>
	`${plural(lists.yarns.length, "yarn", "yarns")} and ${plural(lists.wips.length, "project", "projects")}`;

export function FilesMenu() {
	const { state, update, say } = useApp();
	const menu = useRef<HTMLDivElement>(null);
	const picker = useRef<HTMLInputElement>(null);
	const lists: Lists = { yarns: state.yarns, wips: state.wips };

	const saveExcel = async () => {
		menu.current?.hidePopover();
		try {
			download("yarn-stash.xlsx", await excelFile(lists));
			say(`Saved ${describe(lists)} to yarn-stash.xlsx.`);
		} catch {
			say("Couldn’t make the Excel file. Check your connection and try again.");
		}
	};

	const saveBackup = async () => {
		menu.current?.hidePopover();
		try {
			const backup = backupJson(lists, await downloadPhotos(lists.yarns));
			download("yarn-stash.json", new Blob([backup], { type: "application/json" }));
			say(`Saved ${describe(lists)} to yarn-stash.json.`);
		} catch {
			say("Couldn’t collect the photos for the backup. Check your connection and try again.");
		}
	};

	const loadBackup = async (file: File) => {
		let imported: ReturnType<typeof readBackup>;
		try {
			imported = readBackup(await file.text());
		} catch {
			say("That file isn’t a yarn stash backup. Choose a .json file saved from here.");
			return;
		}
		const known = new Set([...lists.yarns, ...lists.wips]);
		const next = addImported(lists, imported);
		const added: Lists = {
			yarns: next.yarns.filter((yarn) => !known.has(yarn)),
			wips: next.wips.filter((wip) => !known.has(wip)),
		};
		if (added.yarns.length + added.wips.length === 0) {
			say("Everything in that backup is already here.");
			return;
		}
		try {
			await restorePhotos(imported.photos);
		} catch {
			say("Couldn’t upload the photos in that backup, so nothing was added. Try again.");
			return;
		}
		update((now) => addImported(now, imported));
		const yarnIds = new Set(added.yarns.map((yarn) => yarn.id));
		const wipIds = new Set(added.wips.map((wip) => wip.id));
		say(`Added ${describe(added)}.`, () =>
			update((now) => ({
				yarns: now.yarns.filter((yarn) => !yarnIds.has(yarn.id)),
				wips: now.wips.filter((wip) => !wipIds.has(wip.id)),
			})),
		);
	};

	return (
		<div className="files">
			<button type="button" className="button quiet" popoverTarget="files-menu">
				Save or load
			</button>
			<div ref={menu} id="files-menu" popover="auto">
				<button type="button" onClick={() => void saveExcel()}>
					<strong>Save to Excel</strong>
					<span>Yarns and projects, each on their own sheet</span>
				</button>
				<button type="button" onClick={() => void saveBackup()}>
					<strong>Save a backup</strong>
					<span>A .json file you can load again later</span>
				</button>
				<button
					type="button"
					onClick={() => {
						menu.current?.hidePopover();
						picker.current?.click();
					}}
				>
					<strong>Load a backup</strong>
					<span>Adds what’s missing and changes nothing else</span>
				</button>
			</div>
			<input
				ref={picker}
				type="file"
				accept=".json,application/json"
				aria-label="Backup file"
				hidden
				onChange={(event) => {
					const file = event.target.files?.[0];
					event.target.value = "";
					if (file) {
						void loadBackup(file);
					}
				}}
			/>
		</div>
	);
}
