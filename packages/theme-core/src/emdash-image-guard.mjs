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
 * SITE_URL=http://localhost:4321 served on another port). Every other image request goes on as before.
 */

/** The path EmDash serves uploaded media from (`baseUrl` of its local storage). */
const MEDIA_PATH = "/_emdash/api/media/file";
/** EmDash's own test for a key it serves from storage. */
const FLAT_KEY = /^[A-Za-z0-9._-]+$/;

/** True for Astro's image endpoint (`/_image`, with or without a trailing slash, under any base). */
const isImageEndpoint = (pathname) => /(^|\/)_image\/?$/.test(pathname);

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

/** Astro middleware: 403 for a refused media `href`, else the next handler. */
export function onRequest(context, next) {
	if (refusal(context.url, context.locals?.emdash?.storage)) {
		return new Response("Forbidden", { status: 403, headers: { "Content-Type": "text/plain", "Cache-Control": "no-store" } });
	}
	return next();
}
