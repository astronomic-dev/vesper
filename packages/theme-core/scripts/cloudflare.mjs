/**
 * The Cloudflare smoke test (a theme's `pnpm test:cloudflare`), all on this computer: no account, no deploy.
 *
 *  1. Builds the EmDash site for Cloudflare into dist/, and runs `wrangler deploy --dry-run` on it, the way a deploy finds
 *     it. The Worker's uncompressed size: over 40 MiB is a warning, over 64 MiB (Cloudflare's limit) a failure.
 *  2. Seeds the demo into a local database (D1) and file store (R2), starts `wrangler dev`, and asks for each page:
 *     its status, its title, and what becomes of a placeholder link.
 *  3. The share card: a whole PNG (decoded to its last byte), 1200 x 630.
 *  4. The photos: an original has an image type, and a smaller size really has the fixed width for the one asked. EmDash sends
 *     the original, with 200, when it cannot resize, so the status says nothing.
 *  5. Search and the scheduler: a post published through EmDash's API is in the search index that the Cron Trigger builds
 *     (cloudflare-search.mjs).
 *  6. Stops the site, builds the Markdown site into the same dist/, and proves that a deploy then sends only files
 *     (cloudflare-static.mjs).
 *
 * `config`: `root` (the project root), `seed(db, uploads)` (loads the demo into a new SQLite file, its images into a
 * folder, each named by its storage key), `pages` (a list of [path, status, title]; a pattern in the title's place is for
 * the body), `placeholder` ({ page, href, kept }: a demo link on `page`, and if this copy's live site keeps it), `card`
 * (the share card's path), `images` (a page with resized photos), `search` (cloudflare-search.mjs), and `static`
 * (optional: cloudflare-static.mjs).
 *
 * Ports: CONTENT_TEST_PORT (default 4399) for the site and the next one for wrangler's inspector. dist/ and
 * .wrangler/deploy/config.json (where a deploy finds the last build) are put back at the end, also after a failure or
 * Ctrl-C; a run that was killed leaves them in .wrangler/test-cloudflare/, and the next run puts them back, and says so.
 *
 * A binding with `"remote": true` in wrangler.jsonc is the real one, also in a build that renders pages ahead and in
 * `wrangler dev`. Every step here turns that off, so none reaches your account.
 */
import { spawn } from "node:child_process";
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, extname, join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { stripVTControlCharacters } from "node:util";
import { addToken, checkSearch } from "./cloudflare-search.mjs";
import { checkStatic } from "./cloudflare-static.mjs";
import { portInUse, title } from "./harness.mjs";
import { servedWidth } from "../src/emdash-image-guard.mjs";

const WARN_MIB = 40;
const LIMIT_MIB = 64;
const IMAGE_TYPES = { ".webp": "image/webp", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".avif": "image/avif", ".gif": "image/gif" };

/** The Worker's uncompressed size in KiB, from wrangler's report. */
export function uploadSize(out) {
	const size = stripVTControlCharacters(out).match(/Total Upload: ([\d.]+) KiB/)?.[1];
	return size && Number(size);
}

/** What is wrong with that size: nothing, or { text, fails }. */
export function sizeProblem(kib) {
	if (!kib) return { text: "wrangler's report has no Worker size", fails: true };
	const mib = kib / 1024;
	if (mib > LIMIT_MIB) return { text: `the Worker is ${mib.toFixed(1)} MiB, over Cloudflare's limit of ${LIMIT_MIB} MiB`, fails: true };
	if (mib > WARN_MIB) return { text: `the Worker is ${mib.toFixed(1)} MiB: Cloudflare's limit is ${LIMIT_MIB} MiB`, fails: false };
}

const decode = (html) => html.replace(/&(?:amp|#38|#x26);/gi, "&");

/** Every resized picture (/_image) a page names. */
export const imageLinks = (html) => [...new Set([...html.matchAll(/\/_image\?[^\s"'<>]+/g)].map(([url]) => decode(url).replace(/,$/, "")))];

const tail = (text, lines = 30) => text.trimEnd().split("\n").slice(-lines).join("\n");

/** True for a link too, also one that leads nowhere (a relative dist/ link, while it is moved aside). */
const isThere = (path) => lstatSync(path, { throwIfNoEntry: false }) !== undefined;

/** Checks 2 to 4, on the running site. */
async function checkSite(ctx, { pages, placeholder, card, images }) {
	const { expect, get, step } = ctx;
	const sharp = createRequire(join(ctx.root, "package.json"))("sharp");

	step("The pages");
	for (const [path, status, want] of pages) {
		const res = await get(path);
		const html = String(res.body);
		const got = title(html);
		console.log(`  ${res.status} ${path}  ${got}`);
		expect(res.status === status, `${path}: ${res.status}, not ${status}`);
		if (want instanceof RegExp) expect(want.test(html), `${path}: nothing in it matches ${want}`);
		else expect(got === want, `${path}: title "${got}", not "${want}"`);
	}
	const { page, href, kept } = placeholder;
	const has = String((await get(page)).body).includes(`href="${href}"`);
	console.log(`  ${page} ${has ? "links" : "does not link"} ${href}`);
	expect(has === kept, kept ? `${page}: the hosted demo lost its link to ${href}` : `${page}: a live site links the placeholder ${href}`);

	step("The share card");
	const png = await get(card);
	const { format } = await sharp(png.body).metadata().catch(() => ({}));
	// The header of a cut-off file still has the size, so read every pixel.
	const size = format === "png" && (await sharp(png.body).raw().toBuffer({ resolveWithObject: true }).then((all) => all.info, () => undefined));
	const shown = `${png.status} ${png.type || "no type"}, ${size ? `${size.width} x ${size.height}` : "no whole PNG"}`;
	console.log(`  ${card}  ${shown}`);
	expect(png.status === 200 && png.type === "image/png" && size && size.width === 1200 && size.height === 630, `${card}: ${shown}, not a PNG of 1200 x 630`);

	step("The photos");
	const width = async (path) => {
		const res = await get(path);
		if (!expect(res.status === 200 && res.type.startsWith("image/"), `${path}: ${res.status} ${res.type}, not an image`)) return;
		const read = await sharp(res.body).metadata().catch(() => undefined);
		if (expect(read, `${path}: not a picture`)) return read.width;
	};
	const originals = new Map();
	let smaller = 0;
	const links = imageLinks(String((await get(images)).body));
	for (const link of links) {
		const params = new URL(link, ctx.base).searchParams;
		const { pathname } = new URL(params.get("href") ?? "", ctx.base);
		if (!originals.has(pathname)) originals.set(pathname, await width(pathname));
		const full = originals.get(pathname);
		const asked = Number(params.get("w"));
		if (!full || !asked) continue;
		const real = await width(link);
		const want = Math.min(servedWidth(asked), full);
		if (real) expect(real === want, `${link}: ${real} px wide, not ${want}`);
		if (want < full) smaller++;
	}
	console.log(`  ${originals.size} originals and ${links.length} sizes of them on ${images}, ${smaller} smaller than the original`);
	expect(smaller > 0, `${images}: no photo in a smaller size`);

	// Cloudflare counts each new size, so odd sizes and shapes of one photo must all be the same picture.
	const photo = encodeURIComponent(new URL(links[0] ?? "/", ctx.base).searchParams.get("href") ?? "");
	const odd = [`/_image?href=${photo}&w=128&f=webp&fit=scale-down`, `/_image?href=${photo}&w=101&h=7&f=webp&fit=fill`, `/_image?w=127&x=1&h=300&fit=cover&position=top&f=webp&href=${photo}`, ...["/%5Fimage", "/%255Fimage", "/_image//"].map((path) => `${path}?href=${photo}&w=90&h=9&f=webp`)];
	const bodies = await Promise.all(odd.map((path) => get(path)));
	const same = bodies.filter((res) => res.status === 200 && res.body.equals(bodies[0].body)).length;
	console.log(`  ${same} of ${odd.length} odd sizes of one photo are one size`);
	for (const [i, res] of bodies.entries()) expect((res.status === 404 && odd[i].startsWith("/%")) || (res.status === 200 && res.body.equals(bodies[0].body)), `${odd[i]}: ${res.status}, a size of its own`);
}

export async function runCloudflare(config) {
	const root = join(config.root instanceof URL ? fileURLToPath(config.root) : config.root, "/");
	const port = Number(process.env.CONTENT_TEST_PORT ?? 4399);
	const base = `http://localhost:${port}`;
	const temp = realpathSync(mkdtempSync(join(tmpdir(), "test-cloudflare-")));
	const state = join(temp, "state");
	const db = join(temp, "seed.db");
	const uploads = join(temp, "uploads");
	const env = { ...process.env, ASTRO_TELEMETRY_DISABLED: "1", CI: "1", WRANGLER_SEND_METRICS: "false" };
	const worker = { CONTENT_SOURCE: "emdash", EMDASH_HOST: "cloudflare", EMDASH_REMOTE_BINDINGS: "false", SITE_URL: base };
	const dist = join(root, "dist");
	const built = join(dist, "server/wrangler.json");
	const pointer = join(root, ".wrangler/deploy/config.json");
	const aside = join(root, ".wrangler/test-cloudflare");
	const wrangler = join(root, "node_modules/wrangler/bin/wrangler.js");
	const began = Date.now();
	const seconds = () => Math.round((Date.now() - began) / 1000);

	/** The children that run, each the head of its own process group: a kill takes wrangler's workerd too. */
	const children = new Set();
	const kill = (child) => {
		try {
			process.kill(-child.pid, "SIGKILL");
		} catch {}
	};
	const start = (args, extra) => {
		const child = spawn(process.execPath, args, { cwd: root, env: { ...env, ...extra }, detached: true, stdio: ["ignore", "pipe", "pipe"] });
		child.out = "";
		for (const stream of [child.stdout, child.stderr]) stream.setEncoding("utf8").on("data", (data) => (child.out += data));
		child.closed = new Promise((resolve) => child.once("close", resolve));
		children.add(child);
		child.closed.then(() => children.delete(child));
		return child;
	};

	/** The developer's build and pointer: moved to `aside`, and back. `ready` says that `aside` holds all there was. */
	const ready = join(aside, "ready");
	const putBack = () => {
		if (!existsSync(aside)) return;
		if (existsSync(ready)) {
			for (const path of [dist, pointer]) rmSync(path, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
			rmSync(ready, { recursive: true });
		}
		for (const [from, to] of [["dist", dist], ["config.json", pointer]]) {
			if (!isThere(join(aside, from))) continue;
			mkdirSync(dirname(to), { recursive: true });
			renameSync(join(aside, from), to);
		}
		rmSync(aside, { recursive: true, force: true });
	};
	const moveAside = () => {
		if (existsSync(aside)) {
			putBack();
			console.log("The last run here was killed. dist/ is again as it was before that run: if you made a newer build since, build again.");
		}
		mkdirSync(aside, { recursive: true });
		if (isThere(dist)) renameSync(dist, join(aside, "dist"));
		if (isThere(pointer)) renameSync(pointer, join(aside, "config.json"));
		mkdirSync(ready);
	};

	let locked = false;
	const cleanup = () => {
		for (const child of children) kill(child);
		if (locked) putBack();
		locked = false;
		rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
	};
	process.on("exit", cleanup);
	for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGHUP", 129]]) process.on(signal, () => process.exit(code));

	const problems = [];
	let server;
	const ctx = {
		root,
		port,
		base,
		temp,
		env,
		state,
		db,
		expect(ok, problem) {
			if (!ok) problems.push(problem);
			return ok;
		},
		step: (text) => console.log(`\n${text}  (at ${seconds()} s)`),
		async run(args, extra = {}) {
			const child = start(args, extra);
			const timer = setTimeout(() => {
				child.out += "\nStopped: it ran for more than 5 minutes.";
				kill(child);
			}, 300_000);
			await child.closed;
			clearTimeout(timer);
			return { status: child.exitCode, out: child.out };
		},
		async get(path) {
			// A redirect could lead to the live site, and its answer would pass here.
			const res = await fetch(new URL(path, base), { redirect: "manual", signal: AbortSignal.timeout(30_000) });
			return { status: res.status, type: res.headers.get("content-type") ?? "", body: Buffer.from(await res.arrayBuffer()) };
		},
		log: () => server?.out ?? "",
	};

	/** One run at a time in this folder: each writes dist/. The system lets the lock go when a run ends, whatever ends it. */
	const lock = async () => {
		mkdirSync(join(root, ".wrangler"), { recursive: true });
		// The same file as test-demo-content.mjs, which writes the pointer too.
		const file = new DatabaseSync(join(root, ".wrangler/demo-content.lock"), { timeout: 0 });
		for (let i = 0; ; i++) {
			try {
				file.exec("BEGIN EXCLUSIVE");
				locked = true;
				return file;
			} catch (err) {
				if (!/locked/.test(err.message) || i >= 600) throw err;
				if (i === 0) console.log("Another run is on in this folder. Waiting for it.");
				await sleep(1000);
			}
		}
	};
	const freePorts = async () => {
		for (const p of [port, port + 1]) if (await portInUse(p)) throw new Error(`Port ${p} is in use. Set CONTENT_TEST_PORT.`);
	};

	/** The demo in the local stores: the images through wrangler's own bindings, the database as a file in its place. */
	const seed = async () => {
		mkdirSync(uploads);
		await config.seed(db, uploads);
		ctx.token = addToken(db);
		const sql = new DatabaseSync(db);
		sql.exec("PRAGMA wal_checkpoint(TRUNCATE); PRAGMA journal_mode = DELETE;");
		sql.close();
		const { getPlatformProxy } = createRequire(join(root, "package.json"))("wrangler");
		const proxy = await getPlatformProxy({ configPath: built, persist: { path: join(state, "v3") }, remoteBindings: false });
		let files = 0;
		try {
			// Makes the database's file.
			await proxy.env.DB.prepare("SELECT 1").run();
			for (const name of readdirSync(uploads)) {
				const contentType = IMAGE_TYPES[extname(name).toLowerCase()];
				if (!contentType) continue;
				await proxy.env.MEDIA.put(name, readFileSync(join(uploads, name)), { httpMetadata: { contentType } });
				files++;
			}
		} finally {
			await proxy.dispose();
		}
		const dir = join(state, "v3/d1/miniflare-D1DatabaseObject");
		const made = readdirSync(dir).filter((name) => name.endsWith(".sqlite") && !name.startsWith("metadata"));
		if (made.length !== 1) throw new Error(`${made.length} D1 databases in ${dir}, not 1`);
		for (const end of ["-wal", "-shm"]) rmSync(join(dir, made[0] + end), { force: true });
		copyFileSync(db, join(dir, made[0]));
		console.log(`  the demo database and ${files} images`);
	};

	const startSite = async () => {
		await freePorts();
		// --local: no remote bindings.
		server = start([wrangler, "dev", "--local", "--ip", "localhost", "--config", built, "--persist-to", state, "--port", String(port), "--inspector-port", String(port + 1), "--show-interactive-dev-session=false"], worker);
		// Its own word for it: another program could have taken the port, and answer.
		const ready = () => stripVTControlCharacters(server.out).split("\n").some((line) => line.trim().endsWith(`Ready on ${base}`));
		for (let i = 0; i < 240 && server.exitCode === null; i++) {
			if (ready() && await ctx.get("/").then((r) => r.status < 500, () => false)) return;
			await sleep(500);
		}
		throw new Error(`wrangler dev did not start:\n${tail(server.out)}`);
	};
	const stopSite = async () => {
		if (!server) return;
		kill(server);
		await server.closed;
		server = undefined;
	};

	const main = async () => {
		await freePorts();
		moveAside();

		ctx.step("The Cloudflare build");
		const build = await ctx.run([join(root, "node_modules/astro/bin/astro.mjs"), "build"], worker);
		if (build.status !== 0) throw new Error(`The Cloudflare build failed:\n${tail(build.out)}`);
		const dry = await ctx.run([wrangler, "deploy", "--dry-run"], worker);
		if (dry.status !== 0) throw new Error(`wrangler deploy --dry-run failed:\n${tail(dry.out)}`);
		const size = uploadSize(dry.out);
		if (size) console.log(`  the Worker: ${Math.round(size)} KiB`);
		const problem = sizeProblem(size);
		if (problem?.fails) problems.push(problem.text);
		else if (problem) console.log(`  WARNING  ${problem.text}`);

		ctx.step("The demo, in local stores");
		await seed();
		ctx.step(`wrangler dev (${base})`);
		await startSite();
		try {
			await checkSite(ctx, config);
			await checkSearch(ctx, config.search);
		} finally {
			if (problems.length) console.log(`\nThe Worker's log ends:\n${tail(ctx.log(), 15)}`);
			await stopSite();
		}
		await checkStatic(ctx, config.static);
	};

	let held;
	try {
		held = await lock();
		await main();
	} catch (err) {
		problems.push(err.message);
	}
	cleanup();
	held?.close();
	console.log(`\n${seconds()} s`);
	if (problems.length) {
		console.log(`FAIL  ${problems.length} problem(s)\n${problems.map((p) => `  - ${p}`).join("\n")}`);
		process.exit(1);
	}
	console.log("OK    the site runs on Cloudflare");
	process.exit(0);
}
