/**
 * Part of the Cloudflare smoke test (a theme's `pnpm test:cloudflare`): a Markdown build after an EmDash one goes online as
 * files only, with no Worker and no database. Call it with the Worker stopped, its build still in dist/, and wrangler's
 * pointer to that build in .wrangler/deploy/config.json. It writes to dist/. Every deploy here is a dry run.
 *
 *  1. With the Worker build in dist/, the deploy of files stops at its guard (scripts/check-static.mjs).
 *  2. A Markdown build into the same dist/ leaves only a static site there.
 *  3. The deploy of files then passes: files from dist/, no bindings, and no code but the empty Worker that wrangler makes.
 *  4. A plain `wrangler deploy`, which follows the pointer, stops: the old Worker cannot go online by mistake.
 *
 * What wrangler prints decides. An answer it does not give, or gives in other words, is a problem and not a pass.
 *
 * `ctx`: from the runner; problems go to `ctx.expect`. `config`: optionally `wrangler` (the wrangler file for a deploy of
 * files) and `files` (what dist/ must hold after the Markdown build).
 */
import { existsSync, readdirSync, readFileSync, realpathSync } from "node:fs";
import { join, resolve } from "node:path";
import { stripVTControlCharacters } from "node:util";

/** What only a Worker build has at the top of dist/. */
const WORKER_PARTS = ["server", "client", "_worker.js", "entry.mjs"];
/** The script wrangler makes for a site that has files and no code. */
const EMPTY_WORKER = "no-op-worker.js";
const DRY_RUN_DONE = "--dry-run: exiting now";

const tail = (text) => text.trim().split("\n").slice(-30).join("\n");
const real = (path) => (existsSync(path) ? realpathSync(path) : path);

export async function checkStatic(ctx, { wrangler = "wrangler.static.jsonc", files = ["index.html", "404.html"] } = {}) {
	const { root, expect } = ctx;
	const dist = join(root, "dist");
	const pointer = join(root, ".wrangler/deploy/config.json");
	// Over the shell's. `undefined` takes a variable out; wrangler's log level could hide the lines this reads.
	const env = { ...ctx.env, CONTENT_SOURCE: "markdown", EMDASH_HOST: undefined, CLOUDFLARE_ENV: undefined, WRANGLER_LOG: "log" };
	const run = async (...args) => {
		const { status, out } = await ctx.run(args, env);
		return { status, out: stripVTControlCharacters(out) };
	};
	const deploy = (...args) => run(join(root, "node_modules/wrangler/bin/wrangler.js"), "deploy", "--dry-run", ...args);

	ctx.step(`A deploy of files (${wrangler}) while dist/ holds the Worker build`);
	if (!expect(existsSync(join(dist, "server/entry.mjs")), "dist/ holds no Worker build, so the checks of a later Markdown build prove nothing")) return;
	const guarded = await deploy("--config", wrangler);
	const stopped = guarded.status !== 0 && !guarded.out.includes(DRY_RUN_DONE);
	if (expect(stopped, `${wrangler} deploys a Worker build as files: the server's code would be public`)) {
		if (expect(guarded.out.includes("dist/ is not a static build"), `${wrangler}: the deploy of a Worker build stopped, but not at scripts/check-static.mjs:\n${tail(guarded.out)}`)) console.log("  stopped by scripts/check-static.mjs");
	}

	ctx.step("A Markdown build into the same dist/");
	const built = await run(join(root, "node_modules/astro/bin/astro.mjs"), "build");
	if (!expect(built.status === 0, `the Markdown build failed:\n${tail(built.out)}`)) return;
	for (const name of WORKER_PARTS) expect(!existsSync(join(dist, name)), `dist/${name} is still there after a Markdown build`);
	for (const name of files) expect(existsSync(join(dist, name)), `the Markdown build has no dist/${name}`);

	ctx.step(`The deploy of files (${wrangler})`);
	const outDir = join(ctx.temp, "static-deploy");
	const sent = await deploy("--config", wrangler, "--outdir", outDir);
	if (expect(sent.status === 0 && sent.out.includes(DRY_RUN_DONE), `${wrangler}: the dry run failed:\n${tail(sent.out)}`)) {
		const [, count, dir] = /Read (\d+) files? from the assets directory (.+)/.exec(sent.out) ?? [];
		expect(Number(count) > 0 && real(resolve(root, dir.trim())) === real(dist), `${wrangler}: wrangler does not say that it sends the files in dist/:\n${tail(sent.out)}`);
		expect(/^No bindings found\.?$/m.test(sent.out), `${wrangler}: wrangler does not say "No bindings found". A site of files needs none:\n${tail(sent.out)}`);
		const code = existsSync(outDir) ? readdirSync(outDir, { recursive: true }).filter((name) => !/(^|[\\/])README\.md$|\.map$/.test(name)) : [];
		expect(code.length === 1 && code[0] === EMPTY_WORKER, `${wrangler}: the deploy has code of its own (${code.join(", ") || "none found, not even wrangler's empty Worker"})`);
		console.log(`  ${count ?? "?"} files, code: ${code.join(", ") || "none"}`);
	}

	ctx.step("A plain wrangler deploy, which looks for the old Worker");
	// Without the pointer, it would stop for another reason, or not at all.
	const target = existsSync(pointer) ? JSON.parse(readFileSync(pointer, "utf8")).configPath : undefined;
	expect(target === "../../dist/server/wrangler.json", `.wrangler/deploy/config.json does not point at the Worker build in dist/ (${target})`);
	const plain = await deploy();
	if (expect(plain.status !== 0 && !plain.out.includes(DRY_RUN_DONE), "a plain wrangler deploy after a Markdown build sends a Worker")) {
		if (expect(/dist[\\/]server[\\/]wrangler\.json"?,? does not exist/.test(plain.out), `a plain wrangler deploy stopped, but not because the Worker build is gone:\n${tail(plain.out)}`)) console.log("  stopped: the Worker build is gone");
	}
}
