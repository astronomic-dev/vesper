/** The module the `publicFiles()` Vite plugin serves (public-files.mjs). */
declare module "virtual:astronomic/public-files" {
	/** True when a site path (`/files/cv.pdf`, with or without a query or a hash) is a file in public/. */
	export const isPublicFile: (path: string) => boolean;
}
