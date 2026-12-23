/**
 * The files in public/, for code that runs where there is no project folder. In `astro dev` on Cloudflare a page runs in
 * a Worker, which cannot look at the disk, so a check such as "is this CV really in public/?" asks the build instead.
 *
 *   // astro.config.mjs
 *   import { publicFiles } from "@astronomic/theme-core/public-files";
 *   vite: { plugins: [publicFiles()] }
 *
 *   // src/env.d.ts
 *   /// <reference types="@astronomic/theme-core/public-files/virtual" />
 *
 *   // where the check runs: import it there each time, so `astro dev` sees a file added since
 *   const { isPublicFile } = await import("virtual:astronomic/public-files");
 *   isPublicFile("/files/cv.pdf");
 */
import { readdirSync, statSync } from "node:fs";
import { join, relative, sep } from "node:path";

const ID = "virtual:astronomic/public-files";
const RESOLVED = `\0${ID}`;

/** Every file under `dir`, links followed, as Astro copies them. None when there is no such folder. */
function filesIn(dir) {
	if (!statSync(dir, { throwIfNoEntry: false })?.isDirectory()) return [];
	return readdirSync(dir).flatMap((name) => {
		const path = join(dir, name);
		return statSync(path, { throwIfNoEntry: false })?.isFile() ? [path] : filesIn(path);
	});
}

/** The Vite plugin that serves `virtual:astronomic/public-files`. The folder is Astro's `publicDir`. */
export function publicFiles() {
	let folder = "";
	return {
		name: "astronomic:public-files",
		configResolved({ publicDir }) {
			// Vite writes paths with "/", also on Windows. An empty one means there is no public folder.
			folder = publicDir && join(publicDir);
		},
		resolveId: (id) => (id === ID ? RESOLVED : null),
		load(id) {
			if (id !== RESOLVED) return null;
			// The names as they are on the disk: a Mac can keep an "é" as two characters, and a host finds the file only by those.
			const paths = folder ? filesIn(folder).map((file) => `/${relative(folder, file).split(sep).join("/")}`) : [];
			return [
				'import { posix } from "node:path";',
				`const files = new Set(${JSON.stringify(paths.sort())});`,
				'export const isPublicFile = (path) => files.has(posix.normalize(path.split(/[?#]/)[0]));',
			].join("\n");
		},
		// A file added or removed while `astro dev` runs: make the list again.
		configureServer(server) {
			server.watcher.on("all", (event, file) => {
				if ((event !== "add" && event !== "unlink") || !folder || !join(file).startsWith(folder + sep)) return;
				for (const environment of Object.values(server.environments)) {
					const module = environment.moduleGraph.getModuleById(RESOLVED);
					if (module) environment.reloadModule(module);
				}
			});
		},
	};
}
