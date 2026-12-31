import { useState } from "react";

import { shrinkPhoto, uploadPhoto } from "./photos.ts";

type Status = "idle" | "uploading" | "unreadable" | "offline";

const TEXT: Record<Status, string> = {
	idle: "",
	uploading: "Adding the photo…",
	unreadable: "That file can’t be opened as a picture. Try a JPEG or PNG.",
	offline: "The photo wasn’t uploaded. Check your internet connection and choose it again.",
};

type Props = {
	image: string;
	onChange: (image: string) => void;
	/** True while a photo is on its way, when the yarn can't be saved yet. */
	onBusy: (busy: boolean) => void;
};

export function PhotoPicker({ image, onChange, onBusy }: Props) {
	const [status, setStatus] = useState<Status>("idle");

	const add = async (file: File) => {
		setStatus("uploading");
		onBusy(true);
		let result: Status = "unreadable";
		try {
			const photo = await shrinkPhoto(file);
			result = "offline";
			onChange(await uploadPhoto(photo));
			result = "idle";
		} catch {
			// `result` says how far it got.
		}
		setStatus(result);
		onBusy(false);
	};

	return (
		<fieldset className="photo wide" disabled={status === "uploading"}>
			<legend>Photo</legend>
			<label className="button quiet">
				{image ? "Choose another photo" : "Choose a photo"}
				<input
					type="file"
					accept="image/*"
					onChange={(event) => {
						const file = event.target.files?.[0];
						event.target.value = "";
						if (file) {
							void add(file);
						}
					}}
				/>
			</label>
			{image && (
				<button type="button" className="button danger" onClick={() => onChange("")}>
					Remove photo
				</button>
			)}
			<p role="status">{TEXT[status]}</p>
		</fieldset>
	);
}
