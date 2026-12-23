#!/usr/bin/env node
/**
 * `pnpm seed:emdash [--reset]`, for EmDash on Node only (EMDASH_HOST=node)
 *
 * Loads seed/seed.json (schema and demo content) and seed/seo.json (the demo's SEO fields) into ./data.db, with the
 * demo images in uploads/, or in EMDASH_UPLOADS_DIR when it is set, as for the server (see scripts/lib/demo-db.mjs).
 *
 * EmDash on Cloudflare does not read data.db or uploads/. Its content is in D1 and R2 (wrangler.jsonc). To get the demo
 * content there, import seed/demo.emdash in the admin of a site with no entries: Settings → Transfer.
 *
 * --reset deletes data.db and the demo images in that folder first, and no other upload. Without it, the script stops if data.db exists.
 */
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { removeDemoImages, seedDemo } from "./lib/demo-db.mjs";

const cwd = fileURLToPath(new URL("../", import.meta.url));
const db = join(cwd, "data.db");
const reset = process.argv.includes("--reset");

if (existsSync(db)) {
	if (!reset) {
		console.error("data.db exists. Run with --reset to replace it (this deletes its content).");
		process.exit(1);
	}
	for (const suffix of ["", "-wal", "-shm"]) rmSync(`${db}${suffix}`, { force: true });
	removeDemoImages();
}

try {
	const { media, dates } = seedDemo(db);
	console.log(`\nDemo images: ${media}. Publish dates: ${dates}.`);
} catch (err) {
	console.error(err.message);
	process.exit(1);
}
