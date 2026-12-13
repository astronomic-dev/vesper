/**
 * The site's public origin, for every absolute URL a page, feed, sitemap or
 * share card makes. One resolver, so all of them (and EmDash's own SEO URLs)
 * agree. No imports: Node-loadable, safe in any runtime.
 *
 * Order on a server build (EmDash's own order, so EmDash and the theme always
 * name the same address): a real `site` first (fixed at build: the theme's
 * EmDash setup, `@astronomic/theme-core/emdash-site`, gives EmDash the same
 * address then, and sets `site` to it); then, at request time,
 * `EMDASH_SITE_URL` then `SITE_URL` from the runtime environment (behind a
 * proxy the request URL is internal); then a placeholder or local `site`; then
 * the request's origin. A static build uses `site`. So an address set only when
 * the server runs counts only when the build had none, and a changed address
 * needs a new build.
 *
 * A production server treats a placeholder `site` (astro.config.mjs's default
 * when SITE_URL is not set) as unset: it uses the request's origin and logs one
 * line asking for SITE_URL, because a placeholder would point every canonical,
 * feed and share image at a site that is not this one. `astro dev` and static
 * builds keep `site` as it is. `declaredOrigin` gives the address as configured.
 * The request's origin is `Astro.url`'s: `localhost` and the port unless Astro's
 * `security.allowedDomains` names the host.
 */
export type PublicOriginInput = {
	/** `Astro.site` (astro.config.mjs `site`). */
	site?: string | URL;
	/** The request URL (`Astro.url`). */
	url?: string | URL;
	/** The build output (`import.meta.env.CONTENT_OUTPUT`). */
	output?: string;
	/** The runtime environment. Default `process.env` where there is one. */
	env?: Record<string, string | undefined>;
	/** Where the one line asking for SITE_URL goes. Default `console.warn`. */
	warn?: (text: string) => void;
};

/** The origin of an http(s) URL, or undefined. */
function httpOrigin(value: string | URL | undefined): string | undefined {
	if (!value) return undefined;
	try {
		const url = new URL(value);
		return url.protocol === "http:" || url.protocol === "https:" ? url.origin : undefined;
	} catch {
		return undefined;
	}
}

/** The origin the runtime environment names, on a server build. */
function runtimeOrigin({ output, env }: PublicOriginInput): string | undefined {
	if (output !== "server") return undefined;
	const vars = env ?? (typeof process !== "undefined" ? process.env : {});
	return httpOrigin(vars.EMDASH_SITE_URL) ?? httpOrigin(vars.SITE_URL);
}

/** True for an origin no real site has: `example.com`, `.org`, `.net`, the `.example` domain, and their subdomains. */
function isPlaceholderOrigin(origin: string): boolean {
	const host = new URL(origin).hostname.replace(/\.$/, "");
	return /(^|\.)example(\.(com|org|net))?$/.test(host);
}

/** Hosts that name this machine, not a live site. */
const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]", "0.0.0.0"]);

/**
 * The origin of `value` when it is a real site's address: http(s), not a placeholder (example.com and the like) and
 * not this machine (localhost, 127.0.0.1, ::1, 0.0.0.0). Else undefined. The one test for "a real `site`" that the
 * EmDash setup and this resolver share.
 */
export function realSiteOrigin(value: string | URL | undefined): string | undefined {
	const origin = httpOrigin(value);
	if (!origin) return undefined;
	const host = new URL(origin).hostname.toLowerCase().replace(/\.$/, "");
	return isPlaceholderOrigin(origin) || LOCAL_HOSTS.has(host) || host.endsWith(".localhost") ? undefined : origin;
}

/** A real `site` on a server build: it outranks the runtime environment (see the order above). */
function builtOrigin({ output, site }: PublicOriginInput): string | undefined {
	return output === "server" ? realSiteOrigin(site) : undefined;
}

let warned = false;

/**
 * The address the site was given, placeholder included: the environment, then `site`, then the request. For a value that
 * must not come from a request's Host header, such as a form's redirect (a proxy's internal address would strand the
 * visitor). Compare it with the placeholder to see that no address is set.
 */
export function declaredOrigin(input: PublicOriginInput): string {
	const origin = builtOrigin(input) ?? runtimeOrigin(input) ?? httpOrigin(input.site) ?? httpOrigin(input.url);
	if (!origin) throw new Error("publicOrigin: no public origin. Set `site` in astro.config.mjs (or SITE_URL).");
	return origin;
}

export function publicOrigin(input: PublicOriginInput): string {
	const origin = declaredOrigin(input);
	const fromRequest = httpOrigin(input.url);
	if (input.output !== "server" || import.meta.env?.DEV || !fromRequest || builtOrigin(input) || runtimeOrigin(input) || !isPlaceholderOrigin(origin)) return origin;
	if (!warned) {
		warned = true;
		(input.warn ?? console.warn)(`Site address: SITE_URL is not set, so links use the address this server sees for the request (now ${fromRequest}). Set SITE_URL to your site's address.`);
	}
	return fromRequest;
}
