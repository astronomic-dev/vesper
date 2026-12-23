/**
 * Draws a card in a Cloudflare Worker, with satori and resvg as WebAssembly. A Worker cannot compile WebAssembly from
 * bytes, so each .wasm file is imported as a module. They start on the first card, not when the file loads: a Worker has
 * one second to start. shareCardOnWorkers() (share-workers.mjs) puts this file in a build in place of share-renderer.ts.
 */
import { initWasm, Resvg } from "@resvg/resvg-wasm";
// @ts-expect-error a .wasm import is a WebAssembly.Module in a Workers build
import resvgModule from "@resvg/resvg-wasm/index_bg.wasm";
import satori, { init as initSatori } from "satori/standalone";
// @ts-expect-error the same
import yogaModule from "satori/yoga.wasm";
import { startHarfBuzz } from "./harfbuzz-workers.ts";
import type { CardNode, DrawFont } from "./share.ts";
import { startOnce } from "./start-once.ts";

// One each, so a retry starts only what failed: resvg refuses a second start.
const startSatori = startOnce(async () => initSatori(yogaModule));
const startResvg = startOnce(() => initWasm(resvgModule));

export async function drawCard(tree: CardNode, fonts: DrawFont[], size: { width: number; height: number }): Promise<Uint8Array> {
	// HarfBuzz too, though satori would start it: satori keeps a failed start for good.
	await Promise.all([startSatori(), startResvg(), startHarfBuzz()]);
	const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { ...size, fonts });
	// resvg's objects live in WebAssembly memory until they are freed.
	const resvg = new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } });
	try {
		const image = resvg.render();
		try {
			return image.asPng();
		} finally {
			image.free();
		}
	} finally {
		resvg.free();
	}
}
