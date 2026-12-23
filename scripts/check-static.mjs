/**
 * Stops a deploy of files (wrangler.static.jsonc runs this first) when dist/ is not a static build. An EmDash build
 * writes to dist/ too, with the server's code in dist/server: a deploy of files would make that code public, on a site
 * with no home page.
 */
import { existsSync } from "node:fs";

const dist = new URL("../dist/", import.meta.url);
const problem = existsSync(new URL("server/entry.mjs", dist)) ? "It holds an EmDash build (dist/server), which needs a server." : existsSync(new URL("index.html", dist)) ? "" : "It has no home page (dist/index.html).";

if (problem) {
	console.error(`
dist/ is not a static build, so there is nothing to put online with wrangler.static.jsonc. ${problem}

  For a Markdown site, build it again, then deploy:
    pnpm build
    pnpm exec wrangler deploy --config wrangler.static.jsonc

  If "pnpm build" makes an EmDash build, set the content source back to "markdown" in astro.config.mjs, and check that
  CONTENT_SOURCE is not set. An EmDash site on Cloudflare uses wrangler.jsonc.
`);
	process.exit(1);
}
