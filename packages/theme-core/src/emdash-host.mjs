/**
 * Where EmDash runs. `emdashHost()` gives a theme's EmDash setup file its Astro adapter, database, storage and extra
 * integrations for one of two hosts:
 *
 *   "cloudflare"  Workers, with D1 (binding DB) and R2 (binding MEDIA), as the theme's wrangler.jsonc sets them.
 *   "node"        A Node server, with a SQLite file and an uploads folder.
 *
 *   const host = await emdashHost("cloudflare");
 *   return { output: "server", adapter: host.adapter, integrations: [...host.integrations, emdash({ database: host.database, storage: host.storage })] };
 *
 * EMDASH_HOST picks the host, else the default the theme passes. Each host's packages load only when it is picked, so a
 * site needs only the ones for its own host.
 */
import { existsSync } from "node:fs";
import { basename, join, resolve } from "node:path";

/** The bindings the Cloudflare host uses. The names in the theme's wrangler.jsonc must be the same. */
const DATABASE = "DB";
const MEDIA = "MEDIA";

/** "cloudflare" or "node": EMDASH_HOST, else the theme's own default. */
export function emdashHostName(fallback = "cloudflare", env = process.env) {
	const name = env.EMDASH_HOST || fallback;
	if (name !== "cloudflare" && name !== "node") {
		throw new Error(`The EmDash host is "${name}". Use "cloudflare" or "node" (in EMDASH_HOST, or as the default in the site's EmDash setup file).`);
	}
	return name;
}

/** The folder the Node host keeps uploaded files in: EMDASH_UPLOADS_DIR, else uploads/ (from the folder the site runs in). */
export function emdashUploads(env = process.env) {
	return env.EMDASH_UPLOADS_DIR || "./uploads";
}

/** { name, adapter, database, storage, integrations } for the picked host. */
export async function emdashHost(fallback, env = process.env) {
	const name = emdashHostName(fallback, env);
	if (name === "node") {
		const [{ default: node }, { local }, { sqlite }] = await Promise.all([import("@astrojs/node"), import("emdash/astro"), import("emdash/db")]);
		return {
			name,
			adapter: node({ mode: "standalone" }),
			// A deploy or a test can point at another database or folder.
			database: sqlite({ url: env.EMDASH_DATABASE_URL || "file:./data.db" }),
			storage: local({ directory: emdashUploads(env), baseUrl: "/_emdash/api/media/file" }),
			integrations: [],
		};
	}
	const [{ default: cloudflare }, { d1, r2 }, { shareCardOnWorkers }, { oneByteSource }] = await Promise.all([
		import("@astrojs/cloudflare"),
		import("@emdash-cms/cloudflare"),
		import("./share-workers.mjs"),
		import("./one-byte-source.mjs"),
	]);
	// What a Workers build of EmDash and our themes needs, one plugin a line.
	const plugins = [
		workersRequire(),
		shareCardOnWorkers(),
		oneByteSource(),
	];
	return {
		name,
		// The smoke test (scripts/cloudflare.mjs) builds with no bindings to an account, also one with `"remote": true`.
		adapter: cloudflare({ remoteBindings: env.EMDASH_REMOTE_BINDINGS !== "false" }),
		database: d1({ binding: DATABASE }),
		storage: r2({ binding: MEDIA }),
		integrations: [workersVite(plugins)],
	};
}

/** The integration that adds the Workers build's Vite plugins, and the binding check for the commands that run a Worker. */
function workersVite(plugins) {
	return {
		name: "astronomic:emdash-on-workers",
		hooks: {
			"astro:config:setup": ({ command, updateConfig }) => {
				// `astro sync` and `astro check` only write types, and `astro preview` runs a Worker that is already built.
				const check = command === "build" || command === "dev" ? [workerBindings()] : [];
				updateConfig({ vite: { plugins: [...plugins, ...check] } });
			},
		},
	};
}

/**
 * The start of the `require` stand-in that Rolldown and esbuild write for a bundled CommonJS package, minified or not:
 * `(x) => typeof require !== "undefined" ? require : typeof Proxy`. The parts are what comes before the test, and the Proxy.
 */
const REQUIRE_SHIM = /(=>\s*)typeof require\s*(?:!==?\s*(["'`])undefined\2|<\s*(["'`])u\3)\s*\?\s*require\s*:(\s*typeof Proxy\b)/g;
/** In the error of Rolldown's own stand-in, which is in a chunk only when something calls it. */
const ROLLDOWN_SHIM = "in an environment that doesn't expose the `require` function";

/**
 * Workers have no `require`. EmDash's sanitize-html pulls in postcss, a CommonJS package that calls `require("path")`
 * and other Node built-ins, and Vite 8 (Rolldown) sends those calls to a stand-in that throws on Workers. This gives the
 * stand-in a real `require` from `node:module` (nodejs_compat; Workers have no import.meta.url, and built-ins need no
 * base). A package that was bundled before it was published can bring its own stand-in, which gets the same.
 *
 * Only the stand-in changes: a chunk can hold a module with a `require` of its own. And no line moves (the import goes on
 * the first line), so the chunk's source map stays right.
 */
function workersRequire() {
	return {
		name: "astronomic:workers-require",
		applyToEnvironment: (environment) => environment.config.consumer === "server",
		renderChunk(code, { fileName }) {
			let create = "__workersCreateRequire";
			while (code.includes(create)) create += "_";
			const changed = code.replace(REQUIRE_SHIM, (_, before, _q, _u, proxy) => `${before}true ? ${create}("/") :${proxy}`);
			if (changed === code) {
				if (!code.includes(ROLLDOWN_SHIM)) return null;
				// Without this the build passes, and the Worker throws when a visitor reaches the call.
				throw new Error(
					`EmDash on Cloudflare: ${fileName} calls \`require\`, which Workers do not have, and this Vite version writes that call in a way ` +
						"the site's build does not know. Go back to the last Vite and Astro versions that worked, or update REQUIRE_SHIM in @astronomic/theme-core's src/emdash-host.mjs.",
				);
			}
			return { code: `import { createRequire as ${create} } from "node:module"; ${changed}`, map: null };
		},
	};
}

/**
 * Stops `astro build` and `astro dev` when the Worker's config lacks a binding EmDash needs. Without this, a site whose
 * wrangler.jsonc was replaced (by one for static files, say) builds a Worker with no database, and says nothing.
 *
 * wrangler reads the file, as it does for the adapter, so comments, TOML and environments need no code here. It runs in
 * `configResolved` because by then the adapter's Vite plugin has read the same file (a broken one gets its own message),
 * and has copied CLOUDFLARE_* from the .env files to process.env.
 */
function workerBindings() {
	return {
		name: "astronomic:worker-bindings",
		async configResolved({ root }) {
			const { unstable_readConfig: readConfig } = await import("wrangler");
			const file = workerConfigFile(root);
			const environment = process.env.CLOUDFLARE_ENV;
			// With no file, the adapter builds from defaults, which have no database and no bucket.
			const config = file ? readConfig({ config: file, env: environment }, { hideWarnings: true }) : {};
			const missing = [];
			if (!config.d1_databases?.some(({ binding }) => binding === DATABASE)) {
				missing.push({ what: `D1 database with the binding "${DATABASE}"`, line: `"d1_databases": [{ "binding": "${DATABASE}", "database_name": "my-site" }]` });
			}
			if (!config.r2_buckets?.some(({ binding }) => binding === MEDIA)) {
				missing.push({ what: `R2 bucket with the binding "${MEDIA}"`, line: `"r2_buckets": [{ "binding": "${MEDIA}", "bucket_name": "my-site-media" }]` });
			}
			if (!missing.length) return;
			const what = missing.map((item) => item.what).join(" and no ");
			const where = file ? `${basename(file)} has no ${what}` : `There is no wrangler.jsonc in ${root}, so the Worker has no ${what}`;
			throw new Error(
				[
					`EmDash on Cloudflare: ${where}${file && environment ? ` in the environment "${environment}" (CLOUDFLARE_ENV)` : ""}.`,
					`EmDash keeps its content in D1 and its media in R2, so the site cannot run without them. Add to ${file ?? "wrangler.jsonc"}${file && environment ? `, under "env" > "${environment}" (an environment does not inherit bindings)` : ""}:`,
					...missing.map(({ line }) => `  ${line}`),
					...(file?.endsWith(".toml") ? ["(shown as JSON; in TOML each is a [[d1_databases]] or [[r2_buckets]] table)"] : []),
					"A config for static files belongs in wrangler.static.jsonc, not in this file. To run EmDash on a Node server instead, set EMDASH_HOST=node.",
				].join("\n"),
			);
		},
	};
}

/** The Worker's config file, by the same rule as the adapter's Vite plugin (@cloudflare/vite-plugin, `findWranglerConfig`). */
function workerConfigFile(root) {
	const named = process.env.CLOUDFLARE_VITE_WRANGLER_CONFIG_PATH;
	if (named) return resolve(root, named);
	return ["wrangler.jsonc", "wrangler.json", "wrangler.toml"].map((name) => join(root, name)).find((path) => existsSync(path));
}
