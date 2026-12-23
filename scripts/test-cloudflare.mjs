#!/usr/bin/env node
/**
 * `pnpm test:cloudflare`: the EmDash site on Cloudflare, on this computer (no account, no deploy). Builds the Worker, runs
 * it with the demo in local stores, and checks its pages, share card, photos and search. The steps are in
 * @astronomic/theme-core/scripts/cloudflare.mjs. CONTENT_TEST_PORT (default 4399) and the next port must be free.
 */
import { runCloudflare } from "@astronomic/theme-core/scripts/cloudflare.mjs";
import { fileURLToPath } from "node:url";
import { hostedDemo } from "../src/utils/placeholders.ts";
import { seedDemo } from "./lib/demo-db.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));

await runCloudflare({
	root,
	seed: (db, uploads) => seedDemo(db, { quiet: true, uploads }),
	/** [path, status, title], or a pattern for the body of a file that has no title. */
	pages: [
		["/", 200, "Rowan Ellery"],
		["/articles", 200, "Articles — Rowan Ellery"],
		["/articles/two-nights-at-stevens-pass", 200, "Winter camping at Stevens Pass, on slide film — Rowan Ellery"],
		["/projects/ridgeline", 200, "Ridgeline — Rowan Ellery"],
		["/about", 200, "I’m Rowan. I make calm software and slow photographs. — Rowan Ellery"],
		["/no-such-page", 404, "Page not found — Rowan Ellery"],
		["/rss.xml", 200, "Rowan Ellery: Articles"],
		["/sitemap.xml", 200, /<urlset\b/],
		["/_emdash/admin/setup", 200, "EmDash Admin"],
	],
	// Only the hosted demo keeps its example.com links on a live site (src/utils/placeholders.ts).
	placeholder: { page: "/projects/ridgeline", href: "https://example.com/ridgeline", kept: hostedDemo(root) },
	card: "/og/card.png",
	images: "/articles/two-nights-at-stevens-pass",
	// Where a new post's page is.
	search: { path: "/articles/" },
});
