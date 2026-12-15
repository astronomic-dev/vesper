/**
 * The site's public address for EmDash, one rule for every theme. A theme's src/content/sources/emdash.setup.mjs wraps
 * `emdash(options)` in `emdashForSite(emdash, options)`; its own database, storage and plugin options stay there.
 *
 * Why: EmDash uses `siteUrl` for its own absolute links, the admin's sign-in and the address in resized photo URLs. It
 * reads EMDASH_SITE_URL and SITE_URL itself, but not Astro's `site`, so a site that sets only the `site` line would have
 * no `siteUrl`. (Before EmDash 1.7 such a site also sent full-size photos; now EmDash resizes them on any address.)
 *
 * The rule (emdashSiteUrl):
 * - EMDASH_SITE_URL, then SITE_URL, as set (EmDash would read them itself the same way).
 * - Else, on `astro build` only, the `site` line when it is a real address: not the example.com placeholder and not
 *   this machine (`realSiteOrigin` in @astronomic/content/public-origin, the test the theme's own links use too).
 * - Never `site` in `astro dev`: there EmDash resizes for the dev server by itself, and a production `siteUrl` would
 *   tie the admin's passkey sign-in to the live host, so local sign-in would fail.
 *
 * On a build that has an address, Astro's `site` is set to it as well, so the theme's links (publicOrigin) and EmDash
 * name the same host. A new address needs a new build.
 *
 * The integration also adds the `/_image` guard (./emdash-image-guard.mjs): a request for an EmDash media path is
 * served from storage or refused, never fetched over the network.
 *
 * Plain Node can load this file (astro.config.mjs imports the setup before Astro runs).
 */
import { realSiteOrigin } from "@astronomic/content/public-origin";

/**
 * The `siteUrl` EmDash builds with, or undefined. `site` is astro.config.mjs's (a string or URL), `command` Astro's
 * ("dev", "build", "preview" or "sync").
 */
export function emdashSiteUrl({ site, command }, env = process.env) {
	const fromEnv = env.EMDASH_SITE_URL || env.SITE_URL;
	if (fromEnv) return fromEnv;
	if (command !== "build" || !realSiteOrigin(site)) return undefined;
	return String(site);
}

/**
 * `emdash(options)` with `siteUrl` from emdashSiteUrl, and the `/_image` guard. EmDash reads its options when it is
 * made, before Astro has read astro.config.mjs, so it is made again in the config hook, with the config's `site` and
 * the command, and every hook is handed to that one.
 */
export function emdashForSite(emdash, options) {
	const first = emdash(options);
	let made = first;
	const hooks = {};
	for (const name of Object.keys(first.hooks)) {
		hooks[name] = (params) => {
			if (name === "astro:config:setup") {
				const siteUrl = emdashSiteUrl({ site: params.config?.site, command: params.command });
				made = siteUrl ? emdash({ ...options, siteUrl }) : first;
				const origin = params.command === "build" ? realSiteOrigin(siteUrl) : undefined;
				if (origin && realSiteOrigin(params.config?.site) !== origin) params.updateConfig?.({ site: origin });
				params.addMiddleware?.({ entrypoint: "@astronomic/theme-core/emdash-image-guard", order: "post" });
			}
			return made.hooks[name]?.(params);
		};
	}
	return { ...first, hooks };
}
