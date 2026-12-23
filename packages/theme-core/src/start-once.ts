/** A start that calls at once share. A success is kept; after a failure the next call starts again. */
export function startOnce<T>(start: () => Promise<T>): () => Promise<T> {
	let started: Promise<T> | undefined;
	return () =>
		(started ??= start().catch((error) => {
			started = undefined;
			throw error;
		}));
}
