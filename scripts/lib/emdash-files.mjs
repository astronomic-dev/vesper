/**
 * EmDash's uploaded photos, fetched from a served server build (the content tests, theme-tests.mjs). The page checks
 * only read the srcset; these fetch the files it names, so a broken variant fails.
 *
 *   emdashImageFiles(pages)          path -> HTML in, each distinct uploaded file out (its storage key), with every
 *                                    srcset candidate any <img> or <source> on those pages names for it
 *   emdashFileProblems(h, pages, o)  for each distinct file, its smallest and its largest candidate answer 200 with an
 *                                    image whose decoded width is the candidate's w descriptor (or the full file's
 *                                    width, when the w descriptor is wider: the service never enlarges, and Astro does
 *                                    not know a remote photo's size, so its srcset may name up to twice the width
 *                                    asked for), and the smallest is
 *                                    fewer bytes than the full file. `o.keys` (the sample's seeded storage keys): each
 *                                    one is shown on those pages. `o.sources` (paths): each shows an uploaded file
 *                                    through a <picture> <source> (Vega's phone crop of the home hero)
 *   foreignHrefProblems(h, key)      the image service never fetches an href on another host (a trap server sees no
 *                                    request), and refuses a key in a folder there and on another port of the site's
 *                                    host
 *
 *   seededKeys(seed)                 the storage keys of a seed's uploaded media values (provider "local")
 *
 * `o.skip(html, at)` leaves out the <img> at index `at` (one the theme draws from the full file on purpose).
 * The same file is in each theme that seeds EmDash photos (scripts/lib/emdash-files.mjs).
 */
import { attrs } from "@astronomic/theme-core/scripts/harness.mjs";

const MEDIA = "/_emdash/api/media/file/";
/** How far a decoded width may be from the width expected: 2% (rounding), at least 2 px. */
const slack = (width) => Math.max(2, width * 0.02);
/** Requests at once: each is a resize on the test server. */
const AT_ONCE = 4;
/** A request the image service should refuse at once; one that takes longer is reported. */
const REFUSE_MS = 10_000;

const unescape = (value) => value.replaceAll("&amp;", "&");

/** The storage key of an uploaded file `url` names, as written or as an image service URL's `href`; else undefined. */
export function mediaKey(url, base = "http://example.com") {
	let u;
	try {
		u = new URL(unescape(url), `${base}/`);
		if (u.pathname.endsWith("/_image")) u = new URL(u.searchParams.get("href") ?? "", `${base}/`);
	} catch {
		return undefined;
	}
	return u.pathname.startsWith(MEDIA) ? decodeURIComponent(u.pathname.slice(MEDIA.length)) : undefined;
}

/** A srcset's candidates as [url, width]; a candidate with no w descriptor has width 0. */
export function srcsetCandidates(srcset = "") {
	return srcset
		.split(/,\s+/)
		.map((part) => part.trim().split(/\s+/))
		.filter(([url]) => url)
		.map(([url, size]) => [unescape(url), /^\d+w$/.test(size ?? "") ? Number.parseInt(size, 10) : 0]);
}

/**
 * Each distinct uploaded file on `pages` (path -> HTML): key -> { candidates: Map(url -> width), sources: Set(path) },
 * from every <img> and <source> whose src or srcset names one. `sources` holds the paths that show it in a <source>.
 */
export function emdashImageFiles(pages, { skip } = {}) {
	const files = new Map();
	for (const [path, html] of Object.entries(pages)) {
		for (const m of html.matchAll(/<(img|source)\b[^>]*>/g)) {
			const [tag, name] = m;
			if (name === "img" && skip?.(html, m.index)) continue;
			const a = attrs(tag);
			const candidates = srcsetCandidates(a.srcset);
			if (a.src) candidates.push([unescape(a.src), 0]);
			for (const [url, width] of candidates) {
				const key = mediaKey(url);
				if (key === undefined) continue;
				const file = files.get(key) ?? { candidates: new Map(), sources: new Set() };
				files.set(key, file);
				if (!file.candidates.has(url) || width) file.candidates.set(url, width || file.candidates.get(url) || 0);
				if (name === "source") file.sources.add(path);
			}
		}
	}
	return files;
}

/** Fetches `url` on the served build: status, content type, bytes and, for an image, its decoded width. */
async function served(h, url, { timeout } = {}) {
	const u = new URL(url, `${h.base}/`);
	let res;
	try {
		res = await fetch(`${h.base}${u.pathname}${u.search}`, { redirect: "manual", signal: timeout ? AbortSignal.timeout(timeout) : undefined });
	} catch (error) {
		return { status: 0, type: "", bytes: 0, error: error.name === "TimeoutError" ? `no answer in ${timeout / 1000} s` : error.message };
	}
	const body = Buffer.from(await res.arrayBuffer());
	const type = res.headers.get("content-type") ?? "";
	let width;
	if (res.status === 200 && type.startsWith("image/")) {
		const { default: sharp } = await import("sharp");
		width = await sharp(body)
			.metadata()
			.then((m) => m.width)
			.catch(() => undefined);
	}
	return { status: res.status, type, bytes: body.byteLength, width };
}

/** Runs `work` over `items`, AT_ONCE at a time, in order. */
async function inTurn(items, work) {
	const out = [];
	for (let i = 0; i < items.length; i += AT_ONCE) out.push(...(await Promise.all(items.slice(i, i + AT_ONCE).map(work))));
	return out;
}

/** One file's problems: its smallest and largest candidate, and the full file. */
async function fileProblems(h, key, file) {
	const problems = [];
	const sized = [...file.candidates].filter(([, width]) => width > 0).sort((a, b) => a[1] - b[1]);
	if (sized.length < 2) return [`uploaded image ${key}: no srcset of two widths (${[...file.candidates.keys()].join(", ")})`];
	const full = await served(h, `${MEDIA}${encodeURIComponent(key)}`);
	if (full.status !== 200 || !full.type.startsWith("image/")) problems.push(`uploaded image ${key}: the full file answers ${full.status || full.error} ${full.type}`);
	const picks = [sized[0], sized.at(-1)];
	const [small, large] = await Promise.all(picks.map(([url]) => served(h, url)));
	for (const [[url, width], got] of [
		[picks[0], small],
		[picks[1], large],
	]) {
		if (got.status !== 200 || !got.type.startsWith("image/")) problems.push(`uploaded image ${key}: ${url} answers ${got.status || got.error} ${got.type}`);
		else if (got.width === undefined || Math.abs(got.width - Math.min(width, full.width ?? width)) > slack(Math.min(width, full.width ?? width))) problems.push(`uploaded image ${key}: ${url} is ${got.width ?? "an undecodable image"} px wide, not ${width}w${full.width < width ? ` (the full file is ${full.width} px)` : ""}`);
	}
	if (full.status === 200 && small.status === 200 && small.bytes >= full.bytes) problems.push(`uploaded image ${key}: the smallest file (${small.bytes} bytes, ${picks[0][1]}w) is not smaller than the full file (${full.bytes} bytes)`);
	return problems;
}

/** See the top of this file. */
export async function emdashFileProblems(h, pages, { keys = [], sources = [], skip } = {}) {
	const files = emdashImageFiles(pages, { skip });
	const problems = [];
	for (const key of keys) if (!files.has(key)) problems.push(`uploaded image ${key}: seeded, but on none of the checked pages`);
	for (const path of sources) if (![...files.values()].some((file) => file.sources.has(path))) problems.push(`${path}: no <source> shows an uploaded image`);
	for (const list of await inTurn([...files], ([key, file]) => fileProblems(h, key, file))) problems.push(...list);
	const [first] = files.keys();
	if (first !== undefined) problems.push(...(await foreignHrefProblems(h, first, files.get(first))));
	return problems;
}

/** Starts a server that only counts the requests it gets, on a port the system picks (so it never takes a test port). */
async function trap() {
	const { createServer } = await import("node:http");
	const seen = [];
	const server = createServer((req, res) => {
		seen.push(req.url);
		res.writeHead(404).end();
	});
	await new Promise((done) => server.listen(0, "127.0.0.1", done));
	return { port: server.address().port, seen, close: () => new Promise((done) => server.close(done)) };
}

/**
 * The image service never fetches an href that is not the site's own: hrefs for `key` on another host (a trap server
 * this starts), flat and in a folder, must reach the trap with no request. A flat key is served from storage whatever
 * its host (EmDash reads the key, never the address), so it may answer 200; a key in a folder must be refused (4xx, no
 * image), on another host and on another port of the host the site's own hrefs name (`file`'s candidates).
 */
export async function foreignHrefProblems(h, key, file) {
	const href = [...(file?.candidates.keys() ?? [])].map((url) => new URL(url, `${h.base}/`)).find((u) => u.pathname.endsWith("/_image"))?.searchParams.get("href");
	const site = new URL(href ?? "/", `${h.base}/`);
	const problems = [];
	const t = await trap();
	let port = site.port ? Number(site.port) + 1 : site.protocol === "https:" ? 8443 : 8080;
	if (port === t.port) port++;
	try {
		const cases = [
			{ other: `http://127.0.0.1:${t.port}${MEDIA}${key}`, refuse: false },
			{ other: `http://127.0.0.1:${t.port}${MEDIA}demo/${key}`, refuse: true },
			{ other: `http://localhost:${t.port}${MEDIA}demo/${key}`, refuse: true },
			{ other: `${site.protocol}//${site.hostname}:${port}${MEDIA}demo/${key}`, refuse: true },
		];
		for (const { other, refuse } of cases) {
			const before = t.seen.length;
			const got = await served(h, `/_image?href=${encodeURIComponent(other)}&w=64&f=webp`, { timeout: REFUSE_MS });
			if (t.seen.length > before) problems.push(`the image service fetched an href on another host: ${other}`);
			else if (refuse && (!(got.status >= 400 && got.status < 500) || got.type.startsWith("image/"))) problems.push(`the image service does not refuse a key in a folder on another host or port: ${other} answers ${got.status || got.error} ${got.type}`);
		}
	} finally {
		await t.close();
	}
	return problems;
}

/** The storage keys of `seed`'s uploaded media values (provider "local"), each once. */
export function seededKeys(seed) {
	const keys = new Set();
	(function walk(value) {
		if (Array.isArray(value)) return value.forEach(walk);
		if (!value || typeof value !== "object") return;
		if (value.provider === "local" && typeof value.meta?.storageKey === "string") keys.add(value.meta.storageKey);
		Object.values(value).forEach(walk);
	})(seed);
	return [...keys];
}
