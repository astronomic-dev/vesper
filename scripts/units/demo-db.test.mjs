/**
 * The demo seed's images (scripts/lib/demo-db.mjs) go where EmDash on Node reads its files: EMDASH_UPLOADS_DIR when it
 * is set, else uploads/. Removing them (`pnpm seed:emdash --reset`) looks in the same folder, and leaves every other file.
 */
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";
import { emdashUploads } from "@astronomic/theme-core/emdash-host";
import { demoUploads, removeDemoImages, seedDemo } from "../lib/demo-db.mjs";

const root = fileURLToPath(new URL("../../", import.meta.url));
const temp = mkdtempSync(join(tmpdir(), "vesper-demo-db-test-"));
const before = process.env.EMDASH_UPLOADS_DIR;
after(() => {
	if (before === undefined) delete process.env.EMDASH_UPLOADS_DIR;
	else process.env.EMDASH_UPLOADS_DIR = before;
	rmSync(temp, { recursive: true, force: true });
});

test("demoUploads: the folder the Node host serves, from the project's folder", () => {
	assert.equal(emdashUploads({}), "./uploads");
	assert.equal(demoUploads({}), join(root, "uploads"));
	assert.equal(demoUploads({ EMDASH_UPLOADS_DIR: "" }), join(root, "uploads"));
	assert.equal(demoUploads({ EMDASH_UPLOADS_DIR: "files" }), join(root, "files"));
	assert.equal(demoUploads({ EMDASH_UPLOADS_DIR: "/data/uploads" }), "/data/uploads");
});

test("the seed writes to EMDASH_UPLOADS_DIR, and a reset removes only the demo images there", () => {
	const uploads = join(temp, "files");
	process.env.EMDASH_UPLOADS_DIR = uploads;
	const { media } = seedDemo(join(temp, "data.db"), { quiet: true });
	const seeded = readdirSync(uploads);
	assert.ok(media > 0 && seeded.length >= media, `${seeded.length} files for ${media} images`);
	assert.ok(seeded.every((name) => name.startsWith("demo-")));

	// Files that are not the demo's, also with a name that looks like it.
	mkdirSync(join(uploads, "demo"));
	const own = ["01JABC.webp", "demo-reel.mp4", "demo/mine.txt"];
	for (const name of own) writeFileSync(join(uploads, name), "mine");
	removeDemoImages();
	for (const name of own) assert.ok(existsSync(join(uploads, name)), `${name} is still there`);
	assert.deepEqual(readdirSync(uploads).sort(), ["01JABC.webp", "demo", "demo-reel.mp4"]);
});

test("removeDemoImages: no folder, nothing to do", () => {
	removeDemoImages(join(temp, "none"));
	assert.ok(!existsSync(join(temp, "none")));
});
