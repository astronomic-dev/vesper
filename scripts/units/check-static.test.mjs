/**
 * `wrangler deploy --config wrangler.static.jsonc` stops when dist/ is not a static build (scripts/check-static.mjs):
 * an EmDash build has server code in there, and no home page. Wrangler itself runs here, with --dry-run.
 */
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, test } from "node:test";
import { fileURLToPath } from "node:url";

const theme = fileURLToPath(new URL("../../", import.meta.url));
const wrangler = join(dirname(createRequire(import.meta.url).resolve("wrangler/package.json")), "bin/wrangler.js");
const root = mkdtempSync(join(tmpdir(), "vesper static "));
after(() => rmSync(root, { recursive: true, force: true }));
mkdirSync(join(root, "scripts"));
for (const file of ["wrangler.static.jsonc", "scripts/check-static.mjs"]) cpSync(join(theme, file), join(root, file));

/** A dry-run deploy of a dist/ with these files. */
function deploy(files) {
	rmSync(join(root, "dist"), { recursive: true, force: true });
	for (const file of files) {
		mkdirSync(dirname(join(root, "dist", file)), { recursive: true });
		writeFileSync(join(root, "dist", file), "x");
	}
	const { status, stdout, stderr } = spawnSync(process.execPath, [wrangler, "deploy", "--dry-run", "--config", "wrangler.static.jsonc"], {
		cwd: root,
		encoding: "utf8",
		env: { ...process.env, WRANGLER_SEND_METRICS: "false", WRANGLER_LOG_PATH: join(root, "logs") },
	});
	return { status, output: stdout + stderr };
}

test("a static build deploys", () => {
	const { status, output } = deploy(["index.html", "404.html"]);
	assert.equal(status, 0, output);
	assert.match(output, /Read 2 files from the assets directory/);
	// A page at /server is a page, not a server.
	assert.equal(deploy(["index.html", "server/index.html"]).status, 0);
});

test("an EmDash build stops, and the message says what to run", () => {
	for (const files of [["server/entry.mjs", "client/robots.txt"], ["server/entry.mjs", "index.html"], ["client/robots.txt"]]) {
		const { status, output } = deploy(files);
		assert.notEqual(status, 0, files.join(", "));
		assert.match(output, /dist\/ is not a static build/);
		assert.match(output, /pnpm build/);
		assert.doesNotMatch(output, /Read \d+ files/, "nothing is uploaded");
	}
});
