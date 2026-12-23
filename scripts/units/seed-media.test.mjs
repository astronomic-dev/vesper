/**
 * Every photo the seeds name resolves to a demo image (scripts/lib/seed-media.mjs): the demo seed and the test-only
 * fixture seed laid over it, and the check itself on a seed that names a folder, a missing file or an unknown media id.
 */
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { test } from "node:test";
import { seedMediaProblems } from "../lib/seed-media.mjs";

const root = new URL("../../", import.meta.url);
const read = (path) => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const media = fileURLToPath(new URL("content/media", root));

test("seed/seed.json: every storage key and uploaded file URL names a demo image", () => {
	assert.deepEqual(seedMediaProblems(read("seed/seed.json"), media, { recursive: true }), []);
});

// The fixtures do not ship: a released copy has none.
const noFixture = !existsSync(new URL("fixtures/noindex/seed.json", root)) && "no fixtures in this copy";
test("fixtures/noindex/seed.json: the same, over the demo seed", { skip: noFixture }, () => {
	assert.deepEqual(seedMediaProblems(read("fixtures/noindex/seed.json"), media, { name: "fixture", base: read("seed/seed.json"), recursive: true }), []);
});

test("seedMediaProblems: a folder, a missing file, a URL to neither and a Portable Text image with an unknown id", () => {
	const [file] = Object.values(read("seed/seed.json").content)
		.flat()
		.flatMap((entry) => JSON.stringify(entry).match(/"storageKey":"demo-([^"]+)"/)?.[1] ?? []);
	const photo = (key, id = key) => ({ provider: "local", id, meta: { storageKey: key } });
	const seed = {
		content: {
			posts: [
				{
					data: {
						image: photo(`demo/${file}`),
						cover: photo("demo-no-such-file.webp"),
						ok: photo(`demo-${file}`, "OK"),
						text: `See /_emdash/api/media/file/demo/${file} and /_emdash/api/media/file/demo-${file}`,
						body: [
							{ _type: "image", asset: { _ref: "NOPE", url: `/_emdash/api/media/file/demo-${file}` } },
							{ _type: "image", asset: { _ref: "OK", url: "/_emdash/api/media/file/demo-other.webp" } },
						],
					},
				},
			],
		},
	};
	const problems = seedMediaProblems(seed, media);
	const at = (where) => problems.filter((p) => p.includes(where)).length;
	assert.ok(at(".image.meta.storageKey") >= 1, "a key in a folder");
	assert.equal(at(".cover.meta.storageKey"), 1, "a missing file");
	assert.ok(at(".text") >= 2, "a URL in a folder, and a demo/ folder named in text");
	assert.equal(at(".body[0].asset"), 1, "an unknown id");
	assert.equal(at(".body[1].asset:"), 1, "an id whose key is not the URL's");
	assert.equal(at(".body[1].asset.url"), 1, "a URL to no file");
	assert.equal(at(".ok"), 0);
});
