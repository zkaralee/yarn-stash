import type { Yarn } from "./model.ts";

const LONGEST_SIDE = 1200;
const QUALITY = 0.82;

/** A smaller JPEG of the picture. Throws if the browser can't open the file. */
export async function shrinkPhoto(file: Blob): Promise<Blob> {
	const picture = await createImageBitmap(file);
	const scale = Math.min(1, LONGEST_SIDE / Math.max(picture.width, picture.height));
	const canvas = document.createElement("canvas");
	canvas.width = Math.max(1, Math.round(picture.width * scale));
	canvas.height = Math.max(1, Math.round(picture.height * scale));
	const context = canvas.getContext("2d");
	if (!context) {
		throw new Error("No canvas");
	}
	// JPEG has no transparency, which would otherwise turn black.
	context.fillStyle = "#fff";
	context.fillRect(0, 0, canvas.width, canvas.height);
	context.drawImage(picture, 0, 0, canvas.width, canvas.height);
	picture.close();
	return new Promise((resolve, reject) => {
		canvas.toBlob(
			(blob) => (blob ? resolve(blob) : reject(new Error("Can't make a JPEG"))),
			"image/jpeg",
			QUALITY,
		);
	});
}

/** Stores the photo and returns its address. Sending the same photo again is harmless. */
export async function uploadPhoto(photo: Blob): Promise<string> {
	const response = await fetch("/photos", {
		method: "POST",
		body: photo,
		signal: AbortSignal.timeout(60_000),
	});
	const answer: unknown = await response.json();
	if (
		response.ok &&
		typeof answer === "object" &&
		answer !== null &&
		"url" in answer &&
		typeof answer.url === "string"
	) {
		return answer.url;
	}
	throw new Error(`HTTP ${response.status}`);
}

function dataUrl(photo: Blob): Promise<string> {
	return new Promise((resolve, reject) => {
		const reader = new FileReader();
		reader.addEventListener("load", () => resolve(String(reader.result)));
		reader.addEventListener("error", () => reject(new Error("Can't read the photo")));
		reader.readAsDataURL(photo);
	});
}

/** The stored photos of these yarns as data: URLs, by address, for a backup. */
export async function downloadPhotos(yarns: Array<Yarn>): Promise<Record<string, string>> {
	const urls = [...new Set(yarns.map((yarn) => yarn.image))].filter((url) =>
		url.startsWith("/photos/"),
	);
	const photos: Record<string, string> = {};
	for (const url of urls) {
		// One at a time, so that a big stash doesn't flood the connection.
		const response = await fetch(url);
		if (response.ok) {
			photos[url] = await dataUrl(await response.blob());
		} else if (response.status !== 404) {
			throw new Error(`HTTP ${response.status}`);
		}
	}
	return photos;
}

/** Puts a backup's photos back. Their addresses come from their content, so they match. */
export async function restorePhotos(photos: Record<string, string>): Promise<void> {
	for (const photo of Object.values(photos)) {
		const response = await fetch(photo);
		await uploadPhoto(await response.blob());
	}
}
