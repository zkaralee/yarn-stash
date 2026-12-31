// Uses the real page in Chrome, the way two people sharing the stash would:
//   node scripts/browser-test.mjs [address]     (npm run dev has to be running, by default)
// It adds its own yarn and project and deletes them again. Never point it at production.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";

import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const address = process.argv[2] ?? "http://localhost:8787";
if (new URL(address).hostname === "yarn-stash.jl147.workers.dev") {
	throw new Error("That is the real stash. Use a review app or local dev.");
}

const run = Date.now().toString(36);
const YARN = `Test yarn ${run}`;
const PROJECT = `Test project ${run}`;
const errors = [];

const browser = await chromium.launch({ channel: "chrome" });

async function visit(options = {}) {
	const context = await browser.newContext(options);
	const page = await context.newPage();
	page.setDefaultTimeout(8000);
	page.on("pageerror", (error) => errors.push(error.message));
	await page.goto(address);
	await page.getByRole("heading", { name: "My Yarn Stash" }).waitFor();
	return page;
}

const saved = (page) => page.locator(".sync.saved").waitFor();
const tile = (page, name) => page.locator(".tile, .project").filter({ hasText: name });
const button = (page, name) => page.getByRole("button", { name, exact: true });
const inSheet = (page, name) => page.locator("dialog").getByText(name, { exact: true });
const list = async () => (await fetch(new URL("/list", address))).json();
const find = async (kind, name) => (await list())[kind].find((item) => item.name === name);

/** Coming back to the tab is what makes a page fetch the others' changes. */
const comeBack = (page) =>
	page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));

async function download(page, choice) {
	await button(page, "Save or load").click();
	const [file] = await Promise.all([
		page.waitForEvent("download"),
		page.getByRole("button", { name: choice }).click(),
	]);
	return { name: file.suggestedFilename(), path: await file.path() };
}

const steps = {
	async "adds a yarn with every field"(ada) {
		await button(ada, "Add yarn").click();
		await ada.getByLabel("Yarn name").fill(YARN);
		await ada.getByLabel("Brand", { exact: true }).fill("Acme");
		await ada.getByLabel("Colorway").fill("Moss");
		await ada.getByRole("radio", { name: "Deep teal" }).click();
		assert.equal(await ada.getByLabel("Pick any other color").inputValue(), "#1f7570");
		await ada.getByLabel("Pick any other color").fill("#336644");
		await inSheet(ada, "Bulky").click();
		await inSheet(ada, "Alpaca").click();
		await ada.getByLabel("Other fibers").fill("yak, silk");
		await ada.getByLabel("Composition").fill("50% alpaca, 30% yak, 20% silk");
		await ada.getByLabel("Skeins").fill("3");
		await ada.getByLabel("Yards per skein").fill("200");
		await ada.getByLabel("Grams per skein").fill("50");
		await ada.getByLabel("Location").fill("Blue bin");
		await button(ada, "Save yarn").click();
		await ada.getByText("600 yards in all").waitFor();
		await saved(ada);
		const { id: _id, ...yarn } = await find("yarns", YARN);
		assert.deepEqual(yarn, {
			name: YARN,
			brand: "Acme",
			color: "Moss",
			colorHex: "#336644",
			weight: "Bulky",
			fiber: "Alpaca, Yak, Silk",
			comp: "50% alpaca, 30% yak, 20% silk",
			qty: 3,
			yards: 200,
			grams: 50,
			location: "Blue bin",
			image: "",
			pastProjects: [],
		});
	},
	async "keeps past projects"(ada) {
		for (const name of ["Hat 2024", "Socks"]) {
			await ada.getByLabel("Past project", { exact: true }).fill(name);
			await button(ada, "Add").click();
		}
		await button(ada, "Remove Hat 2024").click();
		await saved(ada);
		assert.deepEqual((await find("yarns", YARN)).pastProjects, ["Socks"]);
	},
	async "keeps a half-finished edit when the sheet closes"(ada) {
		await button(ada, "Edit yarn").click();
		await ada.getByLabel("Location").fill("Red bin");
		await ada.keyboard.press("Escape");
		await ada.locator("dialog").waitFor({ state: "detached" });
		await tile(ada, YARN).click();
		await inSheet(ada, "Blue bin").waitFor();
		await button(ada, "Edit yarn").click();
		assert.equal(await ada.getByLabel("Location").inputValue(), "Red bin");
		await button(ada, "Save yarn").click();
		await inSheet(ada, "Red bin").waitFor();
		await button(ada, "Close").click();
		await ada.locator("dialog").waitFor({ state: "detached" });
	},
	async "uploads a photo, shrunk"(ada) {
		await tile(ada, YARN).click();
		await button(ada, "Edit yarn").click();
		const picture = await ada.evaluate(() => {
			const canvas = Object.assign(document.createElement("canvas"), { width: 3000, height: 1500 });
			const context = canvas.getContext("2d");
			context.fillStyle = "#c06";
			context.fillRect(0, 0, 3000, 1500);
			return canvas.toDataURL("image/png").split(",")[1];
		});
		const choose = (name, buffer) =>
			ada
				.getByLabel("Choose a photo")
				.setInputFiles({ name, mimeType: "image/png", buffer: Buffer.from(buffer, "base64") });
		await choose("broken.png", "bm90IGEgcGljdHVyZQ==");
		await ada.getByText("can’t be opened as a picture").waitFor();
		await choose("big.png", picture);
		await button(ada, "Remove photo").waitFor();
		await button(ada, "Save yarn").click();
		await button(ada, "Edit yarn").waitFor();
		const width = await ada
			.locator(".hero img")
			.evaluate((image) => image.decode().then(() => image.naturalWidth));
		assert.equal(width, 1200);
		await saved(ada);
		assert.match((await find("yarns", YARN)).image, /^\/photos\/[\da-f]{64}$/);
		await button(ada, "Close").click();
		await ada.locator("dialog").waitFor({ state: "detached" });
	},
	async "searches and filters"(ada) {
		await ada.getByLabel("Search yarn").fill(run);
		await ada.getByLabel("All fibers").selectOption("Yak");
		await ada.getByLabel("All brands").selectOption("Acme");
		await ada.getByLabel("All weights").selectOption("Bulky");
		assert.equal(await ada.locator(".tile").count(), 1);
		await ada.getByRole("link", { name: "Projects" }).click();
		await ada.getByRole("link", { name: "Stash" }).click();
		assert.equal(await ada.getByLabel("Search yarn").inputValue(), run);
		assert.equal(await ada.getByLabel("All weights").inputValue(), "Bulky");
		assert.equal(await ada.locator(".tile").count(), 1);
		await ada.locator(".layouts").getByText("List").click();
		const line = ada.locator(".line");
		await line.getByText("3 skeins, 600 yards").waitFor();
		await line.getByText("200 yards, 50 g each").waitFor();
		await line.getByText("50% alpaca, 30% yak, 20% silk").waitFor();
		await ada.locator(".layouts").getByText("Balls").click();
		await ada.getByLabel("All weights").selectOption("Lace");
		await button(ada, "Show all yarn").click();
		await tile(ada, YARN).waitFor();
	},
	async "adds a project that uses the yarn"(ada) {
		assert.equal(await tile(ada, YARN).locator(".awake").count(), 0);
		await ada.getByRole("link", { name: "Projects" }).click();
		await button(ada, "Add project").click();
		await ada.getByLabel("Project name").fill(PROJECT);
		await ada.getByRole("slider").fill("40");
		await ada.getByText(`Acme ${YARN} in Moss`).click();
		await ada.getByLabel("Needle or hook size").fill("4.5 mm needles");
		await ada.getByLabel("Notes").fill("Size 2");
		await button(ada, "Save project").click();
		await button(ada, "Edit project").waitFor();
		await saved(ada);
		const project = await find("wips", PROJECT);
		assert.equal(project.progress, 40);
		assert.deepEqual(project.yarnIds, [(await find("yarns", YARN)).id]);
	},
	async "changes progress and status from the project"(ada) {
		await ada.getByRole("slider").focus();
		await ada.keyboard.press("ArrowRight");
		assert.equal(await ada.getByLabel("Percent done").inputValue(), "41");
		assert.equal(await ada.locator("dialog .stitch:not(.waiting)").count(), 41);
		await ada.getByLabel("Percent done").fill("63");
		assert.equal(await ada.getByRole("slider").inputValue(), "63");
		assert.equal(await ada.locator("dialog .stitch:not(.waiting)").count(), 63);
		await ada.getByLabel("Percent done").fill("41");
		await inSheet(ada, "Paused").click();
		await saved(ada);
		const { progress, status } = await find("wips", PROJECT);
		assert.deepEqual({ progress, status }, { progress: 41, status: "Paused" });
	},
	async "goes from the project to its yarn, and Back closes it"(ada) {
		await ada.locator(".with-ball").click();
		await ada.getByRole("heading", { name: YARN }).waitFor();
		await ada.locator(".row").filter({ hasText: PROJECT }).getByText("4.5mm").waitFor();
		await ada.goBack();
		await ada.locator("dialog").waitFor({ state: "detached" });
		await ada.getByRole("link", { name: "Stash" }).click();
		await tile(ada, YARN).locator(".awake").waitFor();
	},
	async "saves yarns, projects and progress to Excel"(ada) {
		const { name, path } = await download(ada, "Save to Excel");
		assert.equal(name, "yarn-stash.xlsx");
		const files = unzipSync(await readFile(path));
		const read = (file) => new TextDecoder().decode(files[file]);
		assert.match(read("xl/workbook.xml"), /name="Yarns".*name="Projects"/s);
		const text = Object.keys(files)
			.filter((file) => /sharedStrings|worksheets\/sheet/.test(file))
			.map(read)
			.join("");
		assert.ok([YARN, PROJECT, "Paused", "Size 2"].every((value) => text.includes(value)));
		assert.match(read("xl/worksheets/sheet2.xml"), /<v>0\.41<\/v>/);
	},
	async "loads a backup without doubling anything"(ada) {
		const { path } = await download(ada, "Save a backup");
		const backup = JSON.parse(await readFile(path, "utf8"));
		assert.ok(backup.wips.some((wip) => wip.name === PROJECT));
		assert.match(backup.photos[(await find("yarns", YARN)).image], /^data:image\/jpeg/);
		const before = await list();
		await ada.getByLabel("Backup file").setInputFiles({
			name: "yarn-stash.json",
			mimeType: "application/json",
			buffer: Buffer.from(JSON.stringify(backup)),
		});
		await ada.getByText("Everything in that backup is already here.").waitFor();
		assert.deepEqual(await list(), before);
	},
	async "shows one person's changes to the other, on a phone"(ada, ben) {
		await comeBack(ben);
		await tile(ben, YARN).click();
		await button(ben, "One skein less").click();
		await saved(ben);
		await comeBack(ada);
		await tile(ada, YARN).getByText("2 skeins").waitFor();
	},
	async "keeps the filters behind a button on a phone"(_ada, ben) {
		await button(ben, "Close").click();
		await ben.locator("dialog").waitFor({ state: "detached" });
		assert.equal(await ben.getByLabel("All weights").isVisible(), false);
		await button(ben, "Filters").click();
		await ben.getByLabel("All weights").selectOption("Bulky");
		await button(ben, "Filters (1)").click();
		assert.equal(await ben.getByLabel("All weights").isVisible(), false);
		await tile(ben, YARN).click();
	},
	async "saves what was changed offline once it is back online"(ada, ben) {
		await ben.context().setOffline(true);
		await button(ben, "One skein less").click();
		await ben.locator(".sync.retrying").waitFor();
		assert.equal((await find("yarns", YARN)).qty, 2);
		await ben.context().setOffline(false);
		await saved(ben);
		assert.equal((await find("yarns", YARN)).qty, 1);
		await button(ben, "Close").click();
	},
	async "deletes with a way back"(ada, ben) {
		await tile(ada, YARN).click();
		await button(ada, "Delete").click();
		await tile(ada, YARN).waitFor({ state: "detached" });
		await saved(ada);
		assert.equal(await find("yarns", YARN), undefined);
		await button(ada, "Undo").click();
		await tile(ada, YARN).click();
		await button(ada, "Delete").click();
		await tile(ada, YARN).waitFor({ state: "detached" });
		await ada.getByRole("link", { name: "Projects" }).click();
		await tile(ada, PROJECT).click();
		await button(ada, "Delete").click();
		await tile(ada, PROJECT).waitFor({ state: "detached" });
		await saved(ada);
		await comeBack(ben);
		await tile(ben, YARN).waitFor({ state: "detached" });
		assert.equal(await find("yarns", YARN), undefined);
		assert.equal(await find("wips", PROJECT), undefined);
	},
};

try {
	const [ada, ben] = await Promise.all([
		visit(),
		visit({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }),
	]);
	for (const [name, step] of Object.entries(steps)) {
		try {
			await step(ada, ben);
		} catch (error) {
			await ada.screenshot({ path: "browser-test-failure.png" });
			throw new Error(`Failed: ${name}`, { cause: error });
		}
		console.log(`ok  ${name}`);
	}
	assert.deepEqual(errors, []);
} finally {
	const { yarns, wips } = await list();
	const mine = ({ name }) => name === YARN || name === PROJECT;
	const remove = [
		...yarns.filter(mine).map(({ id }) => ({ kind: "yarn", id })),
		...wips.filter(mine).map(({ id }) => ({ kind: "wip", id })),
	];
	if (remove.length > 0) {
		await fetch(new URL("/changes", address), {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify({ remove }),
		});
	}
	await browser.close();
}
