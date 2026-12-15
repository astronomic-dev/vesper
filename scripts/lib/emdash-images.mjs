/**
 * EmDash's uploaded photos are really resized. An <img> of an uploaded file (/_emdash/api/media/file/<key>, as written or
 * inside an /_image href) has a srcset with more than one distinct file. On EmDash 1.5 and 1.6, a photo is resized only when
 * the build knew the site's address (src/content/sources/emdash.setup.mjs) and its storage key has no folder; otherwise
 * it is a plain <img> of the full file. Not checked: a photo the kit's Avatar draws itself (its round span holds the
 * <img>), as the kit's Byline and AuthorBox do: they take one file, with no srcset.
 *
 *   emdashImageProblems(path, html)  every uploaded image on the page has a srcset of two or more distinct files
 *   inKitAvatar(html, at)            the <img> at `at` is one the kit's Avatar draws
 *
 * The files those srcsets name are fetched in scripts/lib/emdash-files.mjs.
 */
import { attrs } from "@astronomic/theme-core/scripts/harness.mjs";

const MEDIA = "/_emdash/api/media/file/";
const unescape = (value) => value.replaceAll("&amp;", "&");
const decoded = (value) => {
	try {
		return decodeURIComponent(unescape(value));
	} catch {
		return unescape(value);
	}
};

/** True when the <img> at `at` is straight inside the kit's Avatar (its round span), which draws one file. */
export const inKitAvatar = (html, at) => {
	const before = html.slice(Math.max(0, at - 800), at);
	const tag = before.slice(before.lastIndexOf("<span"));
	return /^<span\b(?:[^>"']|"[^"]*"|'[^']*')*>\s*$/.test(tag) && /\bbg-avatar-fill\b/.test(tag);
};

/** The <img> tags' attributes in `html` that show an uploaded EmDash file, but those the kit's Avatar draws. */
export const emdashImages = (html) =>
	[...html.matchAll(/<img\b[^>]*>/g)]
		.filter((m) => !inKitAvatar(html, m.index))
		.map(([tag]) => attrs(tag))
		.filter((a) => decoded(`${a.src ?? ""} ${a.srcset ?? ""}`).includes(MEDIA));

/** A srcset's candidates, as [url, width], narrowest first; each URL once. */
export function srcsetFiles(srcset = "") {
	const files = new Map();
	for (const part of srcset.split(",")) {
		const [url, size] = part.trim().split(/\s+/);
		if (url && !files.has(unescape(url))) files.set(unescape(url), Number.parseInt(size ?? "", 10) || 0);
	}
	return [...files].sort((a, b) => a[1] - b[1]);
}

/** Every uploaded EmDash image on the page has a srcset of two or more distinct files. */
export function emdashImageProblems(path, html) {
	const problems = [];
	for (const a of emdashImages(html)) {
		if (srcsetFiles(a.srcset).length < 2) problems.push(`${path}: an uploaded image is not resized (srcset ${JSON.stringify(a.srcset ?? "")}, src ${a.src})`);
	}
	return problems;
}
