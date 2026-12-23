/** Draws a card on Node, with satori and the native resvg. A Workers build uses share-renderer-workers.ts (see share-workers.mjs). */
import { Resvg } from "@resvg/resvg-js";
import satori from "satori";
import type { CardNode, DrawFont } from "./share.ts";

export async function drawCard(tree: CardNode, fonts: DrawFont[], size: { width: number; height: number }): Promise<Uint8Array> {
	const svg = await satori(tree as unknown as Parameters<typeof satori>[0], { ...size, fonts });
	const png = new Resvg(svg, { fitTo: { mode: "original" }, font: { loadSystemFonts: false } }).render().asPng();
	return new Uint8Array(png.buffer, png.byteOffset, png.byteLength);
}
