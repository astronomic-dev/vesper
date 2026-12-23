/**
 * The `/_image` guard for EmDash media, added by `emdashForSite` (./emdash-site.mjs) with order "post" (after EmDash's own middleware has set `locals.emdash`).
 *
 * EmDash's image endpoint serves a media path (`/_emdash/api/media/file/<key>`) from storage only when the key is flat
 * (letters, digits, `.`, `_`, `-`) and the site has storage. Since EmDash 1.7 it answers 404 to any other media path;
 * before, such a path went to Astro's generic endpoint, which could fetch it over the network. This guard stays as a
 * second check, so a media path is never fetched even if a later EmDash passes one on.
 *
 * It answers 403 to an image request whose `href` is an EmDash media path, before any endpoint runs, unless the key is
 * flat and the site has storage. The address in `href` does not matter then: EmDash reads the key from storage, and the
 * address is the one the site was built with, which can have a port the server does not use (a build with
 * SITE_URL=http://localhost:4321 served on another port).
 *
 * On Workers it also limits the sizes of a picture (fixedSize). Cloudflare counts each new size of a picture in a month
 * (5,000 are free), and anyone can ask `/_image` for any size, so without a limit one public photo could use them all.
 * A Node server makes the sizes itself, and serves the size asked for.
 */

/** The path EmDash serves uploaded media from (`baseUrl` of its local storage). */
const MEDIA_PATH = "/_emdash/api/media/file";
/** EmDash's own test for a key it serves from storage. */
const FLAT_KEY = /^[A-Za-z0-9._-]+$/;

/**
 * The widths a picture is served in on Workers. From 640 they are steps of Astro's own `srcset` for a responsive picture,
 * without the ones close to another; the small ones are for avatars and thumbnails.
 */
const WIDTHS = [128, 256, 384, 640, 750, 828, 960, 1080, 1280, 1668, 2048, 2560];

/** True for Astro's image endpoint (`/_image`, with or without a trailing slash, under any base, encoded or not). */
function isImageEndpoint(pathname) {
	try {
		return /(^|\/)_image\/?$/.test(decodeURIComponent(pathname));
	} catch {
		return false;
	}
}

/**
 * Why `/_image` must refuse this request, or undefined to let it through. `url` is the request URL; `storage` whether
 * EmDash has storage (`locals.emdash.storage`).
 */
export function refusal(url, storage) {
	if (!isImageEndpoint(url.pathname)) return undefined;
	const href = url.searchParams.get("href");
	if (!href) return undefined;
	let target;
	try {
		target = new URL(href, url.origin);
	} catch {
		return undefined;
	}
	const path = target.pathname;
	if (!path.toLowerCase().startsWith(MEDIA_PATH)) return undefined;
	if (!path.startsWith(`${MEDIA_PATH}/`) || !FLAT_KEY.test(path.slice(MEDIA_PATH.length + 1))) return "not a stored media key";
	if (!storage) return "no media storage";
	if (target.protocol !== "http:" && target.protocol !== "https:") return "not http(s)";
	return undefined;
}

/** The width Workers serve for an asked one: the next fixed width, or the largest. */
export const servedWidth = (asked) => WIDTHS.find((width) => width >= asked) ?? WIDTHS.at(-1);

/**
 * An image request's URL with a fixed width and nothing else that makes a new size, or undefined when it is not an image
 * request. The picture keeps its own shape: the pages ask for that shape, and their CSS does any crop. Format and quality
 * stay, because Cloudflare does not count them. The order is EmDash's own, which redirects any other.
 */
export function fixedSize(url) {
	const asked = url.searchParams;
	if (!isImageEndpoint(url.pathname) || !asked.get("href")) return undefined;
	const params = new URLSearchParams({ href: asked.get("href") });
	const width = asked.get("w") ?? "";
	if (/^\d+$/.test(width)) params.set("w", String(servedWidth(Number(width))));
	for (const name of ["q", "f"]) if (asked.has(name)) params.set(name, asked.get(name));
	params.set("fit", "scale-down");
	const fixed = new URL(url);
	fixed.search = params.toString();
	return fixed;
}

const onWorkers = () => globalThis.navigator?.userAgent === "Cloudflare-Workers";

/** Astro middleware: 403 for a refused media `href`, else the next handler, on Workers with a fixed size. */
export function onRequest(context, next) {
	if (refusal(context.url, context.locals?.emdash?.storage)) {
		return new Response("Forbidden", { status: 403, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
	}
	const fixed = onWorkers() ? fixedSize(context.url) : undefined;
	return fixed && fixed.search !== context.url.search ? next(fixed) : next();
}
