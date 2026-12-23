/**
 * Part of the Cloudflare smoke test (a theme's `pnpm test:cloudflare`): EmDash's timed work, and the search index it
 * builds. Call it while the Worker runs.
 *
 *  1. `emdash doctor` finds the Cron Trigger in wrangler.jsonc and the Worker's scheduled() handler. The calls below reach
 *     the handler without a trigger, so only this sees a missing one. The built Worker's own config must have one too.
 *  2. The Cron Trigger's call, made again and again, builds the first search index.
 *  3. A post with a word of its own in its title, published through EmDash's content API, is what the site's search engine
 *     finds for that word in the index of the next build, and its page opens. The search plugin waits 10 s after a change,
 *     so one call is not enough.
 *
 * A search build that fails is a problem at once, with its line from the log: a later build that works does not hide it.
 *
 * `ctx`: from the runner, with `token` (`addToken()`, on the database before the site starts). `config`: `path` (where the
 * site has its posts, such as "/articles/"), and optionally `collection` (their EmDash collection; an entry must need no
 * more than a title) and `wait` (the limit for each build, in ms).
 */
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { stripVTControlCharacters } from "node:util";

/** What a Cron Trigger calls, at wrangler dev's address for it. */
const CRON = "/cdn-cgi/handler/scheduled?cron=*+*+*+*+*";
/** The search plugin's public list of index files. */
const MANIFEST = "/_emdash/api/plugins/astronomic-search/manifest";
const WIRED = "scheduler wiring: Cron Trigger and scheduled() handler found";

/** The first line of the Worker's log that says a search build failed. */
export const failedBuild = (log) => stripVTControlCharacters(log).match(/^.*Search: (?:the build failed|build did not publish|deferred build failed).*$/m)?.[0].trim();

/** An API token of a new administrator, written to EmDash's SQLite file `db`. */
export function addToken(db) {
	const token = `ec_pat_${randomBytes(32).toString("base64url")}`;
	const user = randomUUID();
	const sql = new DatabaseSync(db);
	try {
		sql.prepare("INSERT INTO users (id, email, name, role, email_verified) VALUES (?, ?, ?, 50, 1)").run(user, `${user}@example.com`, "Smoke test");
		sql
			.prepare("INSERT INTO _emdash_api_tokens (id, name, token_hash, prefix, user_id, scopes) VALUES (?, ?, ?, ?, ?, ?)")
			.run(randomUUID(), "Smoke test", createHash("sha256").update(token).digest("base64url"), token.slice(0, 11), user, JSON.stringify(["content:read", "content:write"]));
	} finally {
		sql.close();
	}
	return token;
}

export async function checkSearch(ctx, { path, collection = "posts", wait = 60_000 }) {
	const { base, expect, get } = ctx;

	const post = async (route, body) => {
		const res = await fetch(`${base}/_emdash/api/content/${route}`, {
			method: "POST",
			headers: { authorization: `Bearer ${ctx.token}`, "x-emdash-request": "1", "content-type": "application/json" },
			body: JSON.stringify(body),
			redirect: "manual",
			signal: AbortSignal.timeout(30_000),
		});
		const text = await res.text();
		if (!res.ok) throw new Error(`POST ${route}: ${res.status} ${text.slice(0, 300)}`);
		return JSON.parse(text).data;
	};

	/** The index now: its version, and its files' addresses. Nothing before the first build (503). */
	const index = async () => {
		const res = await get(MANIFEST);
		if (res.status === 503) return;
		if (res.status !== 200) throw new Error(`${MANIFEST}: ${res.status}`);
		const { version, locales } = JSON.parse(res.body).indexes?.default ?? {};
		if (!version) throw new Error(`${MANIFEST} names no version`);
		return { version, files: Object.values(locales).map((file) => new URL(file, `${base}${MANIFEST}/`)) };
	};
	/** Its number of pages, and the addresses that the site's own search engine finds in it for `q`. */
	const query = async ({ files }, q) => {
		const { createSearch, minisearchEngine } = await import(pathToFileURL(createRequire(join(ctx.root, "package.json")).resolve("@astronomic-dev/search/core")));
		let count = 0;
		const found = [];
		for (const url of files) {
			const res = await get(url);
			if (res.status !== 200) throw new Error(`${url.pathname}: ${res.status}`);
			const file = JSON.parse(res.body);
			count += file.records.pages.length;
			for (const { items } of createSearch(minisearchEngine.load(file), file.settings).run({ q }).groups) found.push(...items.map(({ page }) => page.url));
		}
		return { count, found };
	};

	/** Makes the Cron Trigger's call until there is an index of another version than `old`. */
	const build = async (old) => {
		const end = Date.now() + wait;
		for (let calls = 1; ; calls++) {
			const res = await get(CRON);
			const failed = failedBuild(ctx.log());
			if (failed) throw new Error(`a search build failed: ${failed}`);
			if (res.status !== 200) throw new Error(`the Cron Trigger's call to the Worker's scheduled() handler failed, or there is no handler: ${res.status} ${String(res.body).trim().slice(0, 300)}`);
			const now = await index();
			if (now && now.version !== old) {
				console.log(`  version ${now.version}, after ${calls} call(s)`);
				return now;
			}
			if (Date.now() > end) throw new Error(`no ${old ? "new " : ""}search index after ${wait / 1000} s and ${calls} calls of the Cron Trigger${old ? ` (still version ${old})` : ""}`);
			await sleep(1000);
		}
	};

	ctx.step("The scheduler (emdash doctor)");
	// Its exit code also counts what it thinks of the database.
	const doctor = stripVTControlCharacters((await ctx.run([join(ctx.root, "node_modules/emdash/dist/cli/index.mjs"), "doctor", "--database", ctx.db], ctx.env)).out);
	const wired = doctor.includes(WIRED);
	const said = doctor.split("\n").filter((line) => /scheduler/i.test(line)).join("\n").trim();
	expect(wired, `emdash doctor does not say "${WIRED}": ${said || `nothing about the scheduler in\n${doctor.trim()}`}`);
	if (wired) console.log("  Cron Trigger and scheduled() handler found");
	// Doctor reads wrangler.jsonc. A deploy sends the build's own file, made for one environment (CLOUDFLARE_ENV).
	const crons = JSON.parse(readFileSync(join(ctx.root, "dist/server/wrangler.json"), "utf8")).triggers?.crons ?? [];
	expect(crons.length > 0, "the built Worker (dist/server/wrangler.json) has no Cron Trigger");

	try {
		ctx.step("The first search index");
		const first = await build();

		ctx.step("A new post, found by search");
		const word = `smoke${randomBytes(6).toString("hex")}`;
		// Without the word: only the title may lead to the page.
		const slug = `test-${randomBytes(6).toString("hex")}`;
		const { item } = await post(collection, { slug, data: { title: `Test ${word}` } });
		await post(`${collection}/${item.id}/publish`, {});
		const { count, found } = await query(await build(first.version), word);
		const url = `${path}${slug}`;
		if (expect(found.length === 1 && found[0].replace(/\/$/, "") === url, `the new search index has ${count} pages, and "${word}" finds ${found.join(", ") || "none"}, not ${url}`)) {
			const page = await get(found[0]);
			const titled = String(page.body).includes(word);
			console.log(`  1 of ${count} pages: ${page.status} ${found[0]}`);
			expect(page.status === 200 && titled, `${found[0]}: search finds it, but the page answers ${page.status}, ${titled ? "with" : "without"} its title`);
		}
	} catch (err) {
		// A problem here says nothing about the checks that follow.
		expect(false, `search: ${err.message}`);
	}
}
