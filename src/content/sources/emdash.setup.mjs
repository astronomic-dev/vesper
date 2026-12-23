/**
 * Astro setup for the EmDash source: server output, the host's adapter, the `emdash()` integration and the search
 * plugin.
 *
 * Where EmDash runs (@astronomic/theme-core/emdash-host): "cloudflare" is Workers, with a D1 database and an R2 bucket
 * (wrangler.jsonc). "node" is a Node server, with a SQLite file (data.db) and a folder (uploads/). Change the default in
 * `emdashHost()` below, or set EMDASH_HOST for one build. The Node host also reads EMDASH_DATABASE_URL and
 * EMDASH_UPLOADS_DIR, for another database file or folder. Two commands in package.json are for Node only: `pnpm start`
 * runs the built server, and `pnpm seed:emdash` puts the demo content in data.db.
 *
 * Search (Astronomic Search: `search()` builds the index from the content, `searchFiles()` serves the dialog's files;
 * it goes after `emdash()`). The plugin searches what the theme's own search does (src/content/search-scope.ts): the
 * talks on /speaking, the items on /uses and a post's category and tags too. Turning a page off in src/theme.config.ts
 * takes it out of the index at the next build.
 *
 * Imports are dynamic, so projects that use another source do not need these packages.
 */
import { searchPluginOptions } from "../search-scope.ts";
import { getConfig } from "../../utils/config.ts";
import { emdashHost } from "@astronomic/theme-core/emdash-host";
import { emdashForSite } from "@astronomic/theme-core/emdash-site";

export default async function setup() {
	const [host, { default: emdash }, { search }, { searchFiles }] = await Promise.all([
		// Where EmDash runs: "cloudflare" (Workers, D1 and R2) or "node" (a server, SQLite and a folder).
		emdashHost("cloudflare"),
		import("emdash/astro"),
		import("@astronomic-dev/search/emdash"),
		import("@astronomic-dev/search/emdash/astro"),
	]);
	return {
		output: "server",
		adapter: host.adapter,
		integrations: [
			...host.integrations,
			// siteUrl: the site's public address (@astronomic/theme-core/emdash-site), so EmDash resizes uploaded photos.
			emdashForSite(emdash, {
				database: host.database,
				storage: host.storage,
				plugins: [search(searchPluginOptions(getConfig().config))],
			}),
			searchFiles(),
		],
	};
}
