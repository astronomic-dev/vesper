/**
 * Every photo a seed names resolves to a demo image (the seed unit test, scripts/units/seed-media.test.mjs). The demo
 * seeding (scripts/lib/demo-db.mjs) copies each image in the media folder to uploads/demo-<file name>, a key with no
 * folder (EmDash resizes only those), so:
 *
 * - each media value's `meta.storageKey` (provider "local") is demo-<file> with no folder, for a file in the media folder;
 * - each uploaded file's URL anywhere in the seed (/_emdash/api/media/file/<key>: a Portable Text image's asset URL, or
 *   a plain URL in any field or text) names such a key, and a Portable Text image's `asset._ref` is the id of a media
 *   value with that same key;
 * - no string names a "demo/" folder (the layout an older seed used).
 *
 * The same file is in each theme that seeds EmDash photos (scripts/lib/seed-media.mjs).
 */
import { existsSync, readdirSync } from "node:fs";
import { basename } from "node:path";

const DEMO_KEY = "demo-";
const MEDIA_URL = /\/_emdash\/api\/media\/file\/([^\s"'()<>?#]*)/g;

/** The file names in `dir`; with `recursive`, in its folders too. */
function mediaFiles(dir, recursive) {
	if (!existsSync(dir)) return new Set();
	return new Set(
		readdirSync(dir, { recursive, withFileTypes: true })
			.filter((entry) => entry.isFile())
			.map((entry) => entry.name),
	);
}

/** The id -> storage key of `seed`'s media values (provider "local"). */
export function mediaIds(seed, ids = new Map()) {
	(function walk(value) {
		if (Array.isArray(value)) return value.forEach(walk);
		if (!value || typeof value !== "object") return;
		if (value.provider === "local" && value.id && typeof value.meta?.storageKey === "string") ids.set(value.id, value.meta.storageKey);
		Object.values(value).forEach(walk);
	})(seed);
	return ids;
}

/**
 * `seed`'s problems, with its demo images in `mediaDir` (`recursive`: and its folders, when the seeding copies those
 * too). `name` heads each problem. `base`: the seed a fixture's seed is laid over, whose media values it may name.
 */
export function seedMediaProblems(seed, mediaDir, { name = "seed.json", base, recursive = false } = {}) {
	const files = mediaFiles(mediaDir, recursive);
	const problems = [];
	const keyProblem = (key, where) => {
		if (key.includes("/")) return `${name}: ${where}: "${key}" is in a folder (a key has no folder, like demo-<file>)`;
		if (!key.startsWith(DEMO_KEY)) return `${name}: ${where}: "${key}" does not start with ${DEMO_KEY}`;
		if (!files.has(key.slice(DEMO_KEY.length))) return `${name}: ${where}: "${key}" names no file in ${basename(mediaDir)}/`;
		return undefined;
	};
	const ids = base ? mediaIds(base) : new Map();
	const refs = [];
	(function walk(value, at) {
		if (Array.isArray(value)) return value.forEach((item, i) => walk(item, `${at}[${i}]`));
		if (typeof value === "string") {
			for (const [, key] of value.matchAll(MEDIA_URL)) {
				const problem = keyProblem(decodeURIComponent(key), at);
				if (problem) problems.push(problem);
			}
			if (/(^|[/"'\s])demo\/[^\s"']+/.test(value)) problems.push(`${name}: ${at}: names a demo/ folder (${value.slice(0, 120)})`);
			return;
		}
		if (!value || typeof value !== "object") return;
		if (value.provider === "local" && "meta" in value) {
			const key = value.meta?.storageKey;
			if (typeof key !== "string") problems.push(`${name}: ${at}: a media value with no storageKey`);
			else {
				const problem = keyProblem(key, `${at}.meta.storageKey`);
				if (problem) problems.push(problem);
				if (value.id) ids.set(value.id, key);
			}
		}
		if (value._type === "image" && value.asset) refs.push([value.asset, `${at}.asset`]);
		for (const [k, item] of Object.entries(value)) walk(item, `${at}.${k}`);
	})(seed, "");
	for (const [asset, at] of refs) {
		const key = [...String(asset.url ?? "").matchAll(MEDIA_URL)][0]?.[1];
		if (!asset._ref || !ids.has(asset._ref)) problems.push(`${name}: ${at}: _ref "${asset._ref}" is no media value's id`);
		else if (key !== undefined && ids.get(asset._ref) !== decodeURIComponent(key)) problems.push(`${name}: ${at}: _ref "${asset._ref}" is ${ids.get(asset._ref)}, but the URL names ${key}`);
	}
	return problems;
}
