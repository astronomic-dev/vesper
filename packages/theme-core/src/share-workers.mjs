/**
 * Share cards in a Cloudflare Workers build. `shareCardOnWorkers()` is a Vite plugin that swaps the renderer behind
 * `renderCard`: Node's (share-renderer.ts, with the native resvg) for the WebAssembly one (share-renderer-workers.ts).
 * Add it only to a Workers build. Node, static and Markdown builds do not load this file, so their cards never change.
 *
 *   import { shareCardOnWorkers } from "@astronomic/theme-core/share-workers";
 *   updateConfig({ vite: { plugins: [shareCardOnWorkers()] } });
 *
 * It also changes three files of two packages as they are read, because neither was made for a Worker. The changes name
 * the packages' own text, so package.json pins both versions, and the build stops when the text is not there.
 */
import { fileURLToPath } from "node:url";

/** A file beside this one, as Vite writes paths (with "/", also on Windows). */
const beside = (name) => fileURLToPath(new URL(name, import.meta.url)).replaceAll("\\", "/");

/**
 * harfbuzzjs is CommonJS that looks for Node or a browser worker and then reads its .wasm file from there. A Worker looks
 * like both and is neither, so those globals are hidden from its files, and each becomes a module (`astro dev` runs it unbundled).
 */
const asModule = (code) =>
	`var module = { exports: {} }, exports = module.exports, require, process, window, document, WorkerGlobalScope, __filename, __dirname;\n${code}\nexport default module.exports;\n`;

/**
 * satori keeps one promise for its layout engine for good, so a failed start could never be tried again, and `init` does
 * not say that it failed. This gives each `init` its own promise and returns it.
 */
const INIT = "function Xd(e){Vd({instantiateWasm(t,r){return Yd(e,t).then(({instance:n})=>{r(n)}).catch(co),{}}}).then(bu).catch(co)}";
const INIT_AGAIN = `${INIT.replace("{Vd(", () => "{Hd=new Promise((e,t)=>{bu=e,co=t});Vd(").slice(0, -1)};return Hd}`;

/** Each changed file: its package, the text that must be in it, and the change. */
const CHANGES = [
	{
		file: /\/harfbuzzjs\/hb\.js$/,
		name: "harfbuzzjs",
		needs: ['typeof window=="object"', 'typeof WorkerGlobalScope!="undefined"', 'typeof process=="object"', 'Module["instantiateWasm"](info,', "module.exports=createHarfBuzz"],
		change: asModule,
	},
	{
		file: /\/harfbuzzjs\/hbjs\.js$/,
		name: "harfbuzzjs",
		// harfbuzz-workers.ts stands in for this one callback.
		needs: ["addFunction(function (ptr) { exports.free(ptr); }, 'vi')", "Module.wasmExports", "module.exports = hbjs"],
		change: asModule,
	},
	{
		file: /\/satori\/dist\/standalone\.js$/,
		name: "satori",
		needs: [INIT, "function Kd(){return Hd}", "Hd=new Promise((e,t)=>{bu=e,co=t})"],
		change: (code) => code.replace(INIT, () => INIT_AGAIN),
	},
];

function transform(code, id) {
	const path = id.replace(/\?.*$/, "").replaceAll("\\", "/");
	const found = CHANGES.find(({ file }) => file.test(path));
	if (!found) return null;
	const missing = found.needs.find((text) => !code.includes(text));
	if (missing) {
		throw new Error(
			`Share cards on Workers: ${path} is not the ${found.name} this plugin knows (it looks for ${JSON.stringify(missing.slice(0, 80))}). ` +
				`Install the exact ${found.name} version in @astronomic/theme-core's package.json, or update src/share-workers.mjs with the package.`,
		);
	}
	return { code: found.change(code), map: null };
}

/** The Vite plugin. */
export function shareCardOnWorkers() {
	const share = beside("./share.ts");
	const renderer = beside("./share-renderer-workers.ts");
	const harfbuzz = beside("./harfbuzz-workers.ts");
	return {
		name: "astronomic:share-card-workers",
		enforce: "pre",
		applyToEnvironment: (environment) => environment.config.consumer === "server",
		/**
		 * `astro dev` bundles packages first, without the plugins of the site. So satori's change goes to that step too, and
		 * the packages that must reach the hooks below stay out of it. Named here, so the first card does not reload the server.
		 */
		configEnvironment(name) {
			if (name !== "ssr" && name !== "prerender") return undefined;
			return {
				optimizeDeps: {
					include: ["@astronomic/theme-core > satori/standalone"],
					exclude: ["@astronomic/theme-core/share", "harfbuzzjs", "@resvg/resvg-wasm"],
					rolldownOptions: { plugins: [{ name: "astronomic:share-card-workers-deps", transform }] },
				},
			};
		},
		resolveId(id, importer) {
			if (id === "./share-renderer.ts" && importer?.replace(/\?.*$/, "").replaceAll("\\", "/") === share) return renderer;
			// satori's import. harfbuzzjs loads its .wasm file from disk; this file gives it a module.
			if (id === "harfbuzzjs") return harfbuzz;
			return null;
		},
		transform,
	};
}
