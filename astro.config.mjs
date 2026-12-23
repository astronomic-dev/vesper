import { existsSync } from "node:fs";
import { satteri } from "@astrojs/markdown-satteri";
import react from "@astrojs/react";
import tailwindcss from "@tailwindcss/vite";
import { defineConfig } from "astro/config";
import { contentSource } from "@astronomic/content/astro";
import { contentTests, privateResponses } from "@astronomic/theme-core/astro";
import { publicFiles } from "@astronomic/theme-core/public-files";
import { astronomicSystem } from "@astronomic-dev/ui/system";
import { searchSetup } from "./src/search/setup.mjs";

// The content source: the one switch. A name of a source in src/content/sources/
// ("markdown", "emdash", or your own). CONTENT_SOURCE overrides it (used by tests).
const content = await contentSource(process.env.CONTENT_SOURCE ?? "markdown", import.meta.url);
// The site search for that source (src/search/): the parts its pages import as `astronomic:search/*`, and a static
// build's index.
const search = await searchSetup(content);

/**
 * Checks src/theme.config.ts when the config loads (src/utils/config.ts, checkConfigFile), so `pnpm check`, `pnpm dev`
 * and every build stop on an unknown id. An EmDash build renders no page while it builds, so without this a typo would
 * build and only show up on the live site.
 */
const configFileCheck = {
	name: "vesper-config-file",
	hooks: {
		"astro:config:setup": async () => {
			const { checkConfigFile } = await import("./src/utils/config.ts");
			const problems = checkConfigFile();
			if (problems.length) throw new Error(`Vesper config file:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
		},
	},
};

export default defineConfig({
	// The public URL. The feed, the sitemap, robots.txt and share cards need it. Set SITE_URL, or edit this line, to the
	// real address before you build: on EmDash the build keeps it for links, share images and the admin sign-in.
	// If the address changes, build and deploy again. On Node, also run the server with the same SITE_URL.
	site: process.env.SITE_URL || "https://example.com",
	// Static for build-time sources (Markdown), server for per-request ones (EmDash).
	output: content.output,
	adapter: content.adapter,
	// Show quotes as written, the same as CMS sources (no automatic curly quotes). Code blocks are plain text in the
	// theme's code face on the look's surface (prose.css), the same as CMS sources: no highlighter colors.
	markdown: { processor: satteri({ features: { smartPunctuation: false } }), syntaxHighlight: false },
	image: {
		layout: "constrained",
		responsiveStyles: true,
	},
	integrations: [
		configFileCheck,
		// EmDash's admin is a React app.
		react(),
		// Design system pages at /system: in `astro dev`, and in a build with ASTRONOMIC_SYSTEM=1.
		astronomicSystem({
			name: "Vesper",
			layout: "./src/system/Layout.astro",
			sections: "./src/system/Sections.astro",
			extras: "./src/system/Extras.astro",
			screens: "./src/system/screens.ts",
			tokens: ["--v-"],
		}),
		...content.integrations,
		// The content tests (with CONTENT_CONFORMANCE set) inject two routes: the adapter
		// conformance check, and a normalized snapshot of every collection that
		// `pnpm test:parity` compares across sources.
		contentTests({ conformance: "./src/content/conformance.route.ts", snapshot: "./src/content/snapshot.route.ts" }),
		// Static builds: Astronomic Search indexes the built pages (dist/_search/). EmDash builds its index itself
		// (src/content/sources/emdash.setup.mjs).
		...search.integrations,
		// Server builds: edit-mode and preview-token requests get private no-store on every response (pages, the
		// feed, the sitemap, cards), so an editor's view is never stored by a shared cache.
		privateResponses(),
	],
	vite: {
		plugins: [
			tailwindcss(),
			// The setup check asks it if the CV is in public/ (src/utils/setup-check.ts).
			publicFiles(),
			// `pnpm test:no-emdash` fails the build on any EmDash or host adapter import.
			...(process.env.CONTENT_FORBID ? [(await import("@astronomic/theme-core/scripts/forbid.mjs")).forbidPlugin()] : []),
		],
		resolve: { alias: { ...content.alias, ...search.alias } },
		// Test only: VESPER_CONFIG overrides the look choices for one build (src/utils/config.ts), VESPER_SETTINGS the
		// settings (src/utils/setup.ts), VESPER_PER_PAGE a smaller page size (src/utils/routes.ts). Empty by default.
		define: {
			...content.define,
			// The hosted demo's copy (src/demo-brand, which no buyer's copy has), and the switch that lets a build with
			// placeholders run. Both are read here, once: a Cloudflare Worker sees no project folder and no shell.
			// The first is not on import.meta.env: a variable with its name, in the shell or in .env, would replace it there.
			__VESPER_HOSTED_DEMO__: JSON.stringify(existsSync(new URL("./src/demo-brand", import.meta.url))),
			"import.meta.env.ASTRONOMIC_ALLOW_PLACEHOLDERS": JSON.stringify(process.env.ASTRONOMIC_ALLOW_PLACEHOLDERS ?? ""),
			"import.meta.env.VESPER_CONFIG": JSON.stringify(process.env.VESPER_CONFIG ?? ""),
			"import.meta.env.VESPER_SETTINGS": JSON.stringify(process.env.VESPER_SETTINGS ?? ""),
			"import.meta.env.VESPER_PER_PAGE": JSON.stringify(process.env.VESPER_PER_PAGE ?? ""),
		},
		// Pre-bundle React (EmDash's admin) so the dev server doesn't re-optimize
		// mid-load (which mixes React chunks and breaks hooks on first visit).
		optimizeDeps: {
			include: ["react", "react-dom", "react-dom/client"],
			// Only a static build has this module, so on EmDash the search for packages to pre-bundle would stop at it.
			exclude: ["virtual:astronomic-search/assets"],
		},
	},
	devToolbar: { enabled: false },
});
