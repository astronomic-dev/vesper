/**
 * HarfBuzz for satori in a Cloudflare Worker: what satori gets when it imports `harfbuzzjs` there (share-workers.mjs).
 * The package itself reads hb.wasm from disk as it loads, which a Worker cannot do. This starts it from an imported
 * module instead, when the first card asks. It uses harfbuzzjs internals, so its version is pinned to satori's.
 */
// @ts-expect-error no types
import createHarfBuzz from "harfbuzzjs/hb.js";
// @ts-expect-error a .wasm import is a WebAssembly.Module in a Workers build
import hbModule from "harfbuzzjs/hb.wasm";
// @ts-expect-error no types
import hbjs from "harfbuzzjs/hbjs.js";
import { startOnce } from "./start-once.ts";

export const startHarfBuzz = startOnce(async () => {
	// harfbuzzjs never settles when its WebAssembly fails to start, so the failure comes on a promise of its own.
	const failed = Promise.withResolvers<never>();
	const instantiateWasm = (imports: WebAssembly.Imports, done: (instance: WebAssembly.Instance) => void) => {
		WebAssembly.instantiate(hbModule as WebAssembly.Module, imports).then(done).catch(failed.reject);
	};
	const hb = await Promise.race([createHarfBuzz({ instantiateWasm }), failed.promise]);
	// harfbuzzjs hands a JS callback to WebAssembly by compiling a small module for it, which a Worker forbids. satori's
	// calls need only one, "free this pointer" (the one "vi" callback), and HarfBuzz's own `free` does that.
	const { addFunction } = hb;
	hb.addFunction = (fn: unknown, signature: string) => addFunction(signature === "vi" ? hb.wasmExports.free : fn, signature);
	return hbjs(hb);
});

/** satori only awaits the default export. A thenable, so nothing starts before that. */
export default { then: (ok: (hb: unknown) => unknown, no: (error: unknown) => unknown) => startHarfBuzz().then(ok, no) };
