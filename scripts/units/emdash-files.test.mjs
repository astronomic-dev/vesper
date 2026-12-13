/**
 * The check that fetches EmDash's uploaded photos (scripts/lib/emdash-files.mjs), against a stand-in server: a broken,
 * mis-sized or too-large variant fails, and an href on another host that is served fails.
 */
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { test } from "node:test";
import sharp from "sharp";
import { emdashFileProblems, emdashImageFiles, foreignHrefProblems, mediaKey, seededKeys, srcsetCandidates } from "../lib/emdash-files.mjs";

const MEDIA = "/_emdash/api/media/file/";
const variant = (key, w) => `/_image?href=${encodeURIComponent(`https://example.com${MEDIA}${key}`)}&amp;w=${w}&amp;f=webp`;
const img = (key, widths) => `<img src="${variant(key, widths.at(-1))}" srcset="${widths.map((w) => `${variant(key, w)} ${w}w`).join(", ")}">`;
const webp = (width) => sharp({ create: { width, height: Math.round(width / 2), channels: 3, background: "#7a8" } }).webp().toBuffer();

/**
 * A stand-in site: the full file is 800 px. `/_image` serves a flat key from storage whatever its host, as EmDash does;
 * a key in a folder on example.com (any port) it "fetches" (answers an image), as Astro would without a guard; on any
 * other host it refuses, or with `fetchOut` really fetches the href. `answer(key, w)` overrides a resize.
 */
async function site(answer, { fetchOut = false } = {}) {
	const full = await webp(800);
	const server = createServer(async (req, res) => {
		const url = new URL(req.url, "http://x");
		if (url.pathname.startsWith(MEDIA)) return res.writeHead(200, { "content-type": "image/webp" }).end(full);
		if (url.pathname !== "/_image") return res.writeHead(404).end();
		const href = new URL(url.searchParams.get("href"));
		const key = href.pathname.slice(MEDIA.length);
		const w = Number(url.searchParams.get("w"));
		if (fetchOut && href.hostname !== "example.com") await fetch(href).catch(() => {});
		if (key.includes("/") && href.hostname !== "example.com") return res.writeHead(403).end("Forbidden");
		const out = (await answer?.(key, w)) ?? { type: "image/webp", body: await webp(Math.min(w, 800)) };
		res.writeHead(out.status ?? 200, { "content-type": out.type }).end(out.body);
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	return { h: { base: `http://127.0.0.1:${server.address().port}` }, close: () => new Promise((done) => server.close(done)) };
}

test("mediaKey and srcsetCandidates read an uploaded file's key and widths", () => {
	assert.equal(mediaKey(variant("demo-a.webp", 400)), "demo-a.webp");
	assert.equal(mediaKey(`${MEDIA}demo-a.webp`), "demo-a.webp");
	assert.equal(mediaKey("/_astro/a.webp"), undefined);
	assert.deepEqual(srcsetCandidates("/a.webp 400w, /b.webp 800w"), [
		["/a.webp", 400],
		["/b.webp", 800],
	]);
});

test("emdashImageFiles: each file once across pages, with its <source> paths, and the skipped <img> left out", () => {
	const files = emdashImageFiles(
		{
			"/": `<picture><source srcset="${variant("demo-tall.webp", 400)} 400w"></picture>${img("demo-a.webp", [400, 800])}<img id="skip" src="${MEDIA}demo-b.webp">`,
			"/about/": img("demo-a.webp", [400, 1200]),
		},
		{ skip: (html, at) => html.startsWith('<img id="skip"', at) },
	);
	assert.deepEqual([...files.keys()].sort(), ["demo-a.webp", "demo-tall.webp"]);
	assert.deepEqual([...files.get("demo-a.webp").candidates.values()].sort((a, b) => a - b), [400, 800, 1200]);
	assert.deepEqual([...files.get("demo-tall.webp").sources], ["/"]);
});

test("seededKeys: each local media value's storage key once", () => {
	const photo = (key) => ({ provider: "local", id: key, meta: { storageKey: key } });
	assert.deepEqual(seededKeys({ content: { a: [{ data: { image: photo("demo-a.webp"), more: [photo("demo-b.webp"), photo("demo-a.webp")] } }] } }), ["demo-a.webp", "demo-b.webp"]);
});

test("emdashFileProblems: real resizes pass, but for a key in a folder on another port of the site's host", async () => {
	const { h, close } = await site();
	try {
		const problems = await emdashFileProblems(h, { "/": img("demo-a.webp", [400, 800, 1600]) }, { keys: ["demo-a.webp"] });
		assert.deepEqual(problems, ["the image service does not refuse a key in a folder on another host or port: https://example.com:8443/_emdash/api/media/file/demo/demo-a.webp answers 200 image/webp"]);
	} finally {
		await close();
	}
});

test("foreignHrefProblems: an href the service fetches reaches the trap and fails", async () => {
	const { h, close } = await site(undefined, { fetchOut: true });
	try {
		const problems = await foreignHrefProblems(h, "demo-a.webp");
		assert.equal(problems.filter((p) => p.startsWith("the image service fetched an href on another host")).length, 3, problems.join("\n"));
	} finally {
		await close();
	}
});

test("emdashFileProblems: a missing seeded file, a missing <source>, a broken, mis-sized or too-large variant", async () => {
	const answers = {
		"demo-broken.webp": () => ({ status: 500, type: "text/plain", body: "no" }),
		"demo-text.webp": () => ({ type: "text/html", body: "<p>" }),
		"demo-wrong.webp": async (w) => ({ type: "image/webp", body: await webp(w === 400 ? 300 : Math.min(w, 800)) }),
		"demo-big.webp": async (w) => ({ type: "image/png", body: await sharp({ create: { width: Math.min(w, 800), height: 200, channels: 3, background: "#000" } }).png({ compressionLevel: 0 }).toBuffer() }),
	};
	const { h, close } = await site((key, w) => answers[key]?.(w));
	try {
		const html = Object.keys(answers).map((key) => img(key, [400, 800])).join("");
		const problems = (await emdashFileProblems(h, { "/": html }, { keys: ["demo-gone.webp"], sources: ["/"] })).filter((p) => !p.startsWith("the image service"));
		const about = (key) => problems.filter((p) => p.includes(key)).length;
		assert.ok(problems.includes("uploaded image demo-gone.webp: seeded, but on none of the checked pages"));
		assert.ok(problems.includes("/: no <source> shows an uploaded image"));
		assert.equal(about("demo-broken.webp"), 2, "both picks answer 500");
		assert.equal(about("demo-text.webp"), 2, "both picks are not images");
		assert.ok(problems.some((p) => p.includes("demo-wrong.webp") && p.includes("is 300 px wide, not 400w")));
		assert.ok(problems.some((p) => p.includes("demo-big.webp") && p.includes("not smaller than the full file")));
		assert.equal(problems.length, 8, problems.join("\n"));
	} finally {
		await close();
	}
});
