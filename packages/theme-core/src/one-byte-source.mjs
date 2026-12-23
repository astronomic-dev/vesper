/**
 * Halves the memory that the program text of a Cloudflare Worker takes. `oneByteSource()` is a Vite plugin that writes the
 * non-ASCII characters of server chunks as escapes. Add it only to a Workers build.
 *
 * V8 stores a script at one byte a character, or at two when it holds one character past Latin-1 (an em dash is enough).
 * A Worker has 128 MB for everything. Vesper with EmDash is 22 MB of text, and 19 MB of it was in chunks with such a character.
 *
 * What a safe escape is depends on where the character is, so each chunk is parsed first:
 *
 * - Strings and plain templates: \uXXXX, with a backslash before the character as part of the escape.
 * - Names: \uXXXX, or \u{XXXXX}, because a name cannot hold half a character.
 * - Regular expressions and tagged templates: no change. Code can read their text (`.source`, `String.raw`).
 * - The rest can only be spaces and comments: a space, or \uXXXX in a comment.
 *
 * A chunk that would still take two bytes after that stays as it is. A function's `toString()` shows the escapes, and still
 * means the same as code.
 *
 * It works on the finished chunk (generateBundle) and not in renderChunk: Rolldown prints the code again between the two,
 * also with `minify: false`, and writes the characters back. So a chunk's file name keeps the hash of the text before the
 * change. If the build makes source maps (the Cloudflare plugin does when the Worker has observability on), their columns
 * move with the text.
 */

/** A non-ASCII character. With "\" before it, the two go together: "\é" is "é", but "\" and "\u00e9" are a backslash and "u00e9". */
const CHARACTER = /\\[^]|[^\x00-\x7f]/gu;
const TWO_BYTES = /[^\x00-\xff]/;
/** U+2028 and U+2029 end a line, in a source map too, and their escapes do not. They are too rare to be worth more code. */
const LINE_ENDS = /[\u2028\u2029]/;

const escapeUnits = (char) => char.replace(/[^]/g, (unit) => `\\u${unit.charCodeAt(0).toString(16).padStart(4, "0")}`);

/** How to write a character, by the place it is in. A place that is not here keeps its text. */
const WRITE = {
	quoted: escapeUnits,
	name: (char) => (char.length === 1 ? escapeUnits(char) : `\\u{${char.codePointAt(0).toString(16)}}`),
	between: (char) => (/\s/.test(char) ? " " : escapeUnits(char)),
};

/** The tokens that can hold a non-ASCII character, in the order of the text: [start, end, place]. */
function tokens(program) {
	const found = [];
	// A list and not recursion: a long chain of "+" makes a very deep tree.
	const left = [program];
	while (left.length) {
		const node = left.pop();
		if (node.type === "TaggedTemplateExpression") {
			for (const { start, end } of node.quasi.quasis) found.push([start, end, "raw"]);
			left.push(node.tag, ...node.quasi.expressions);
			continue;
		}
		if (node.type === "Literal") found.push([node.start, node.end, node.regex ? "raw" : "quoted"]);
		else if (node.type === "TemplateElement") found.push([node.start, node.end, "quoted"]);
		else if (node.type === "Identifier" || node.type === "PrivateIdentifier") found.push([node.start, node.end, "name"]);
		for (const value of Object.values(node)) if (value && typeof value === "object") left.push(value);
	}
	return found.sort((a, b) => a[0] - b[0]);
}

/** The new text, and each change in it: where it ends in the old text, and how much longer the text became. */
function toAscii(code, program) {
	const changes = [];
	const write = (start, end, place) =>
		WRITE[place]
			? code.slice(start, end).replace(CHARACTER, (found, at) => {
					const char = found.replace(/^\\/, "");
					if (char <= "\x7f") return found;
					const text = WRITE[place](char);
					changes.push({ end: start + at + found.length, growth: text.length - found.length });
					return text;
				})
			: code.slice(start, end);
	let result = "";
	let at = 0;
	for (const [start, end, place] of tokens(program)) {
		// `{ é }` is one name in the text and two in the tree.
		if (start < at) continue;
		result += write(at, start, "between") + write(start, end, place);
		at = end;
	}
	return { code: result + write(at, code.length, "between"), changes };
}

const BASE64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/**
 * Moves the columns of a source map's `mappings` with the changes. The text has the same lines as before (";" ends one),
 * and each place on a line (between ",") starts with its distance from the place before it: a base64 number, five bits a
 * digit, lowest first, with the sign in the first bit. Places are in order, so the sign is always plus. Only that number changes.
 */
function moveColumns(mappings, code, changes) {
	const lines = mappings.split(";");
	const lineEnds = /\r\n?|\n|$/g;
	let next = 0;
	let lineStart = 0;
	for (let line = 0; line < lines.length && next < changes.length; line++) {
		lineEnds.lastIndex = lineStart;
		const { index, 0: lineEnd } = lineEnds.exec(code);
		if (changes[next].end <= index) {
			let column = 0;
			let growth = 0;
			let written = 0;
			const move = (place) => {
				let digits = 0;
				let distance = 0;
				for (let more = true; more; digits++) {
					const digit = BASE64.indexOf(place[digits]);
					distance += (digit & 31) * 32 ** digits;
					more = digit > 31;
				}
				column += distance / 2;
				while (next < changes.length && changes[next].end <= lineStart + column) growth += changes[next++].growth;
				let number = (column + growth - written) * 2;
				written = column + growth;
				let start = "";
				do {
					start += BASE64[(number & 31) + (number > 31 ? 32 : 0)];
					number >>>= 5;
				} while (number);
				return start + place.slice(digits);
			};
			if (lines[line]) lines[line] = lines[line].split(",").map(move).join(",");
			while (next < changes.length && changes[next].end <= index) next++;
		}
		lineStart = index + lineEnd.length;
	}
	return lines.join(";");
}

/** The Vite plugin. */
export function oneByteSource() {
	return {
		name: "astronomic:one-byte-source",
		applyToEnvironment: (environment) => environment.config.consumer === "server",
		generateBundle: {
			// Last, so that no other plugin writes the characters back.
			order: "post",
			handler(_options, bundle) {
				for (const file of Object.values(bundle)) {
					const old = file.code;
					if (file.type !== "chunk" || !TWO_BYTES.test(old) || LINE_ENDS.test(old)) continue;
					const { code, changes } = toAscii(old, this.parse(old));
					// No gain, so no change: a token that keeps its text has such a character, or the text is mostly not Latin (EmDash's
					// Japanese messages) and six bytes a character is more than two. So a chunk's upload also grows by less than its length.
					if (TWO_BYTES.test(code) || code.length >= old.length * 2) continue;
					const { map } = file;
					file.code = code;
					if (!map) continue;
					map.mappings = moveColumns(map.mappings, old, changes);
					file.map = map;
					const text = JSON.stringify(map);
					const mapFile = bundle[`${file.fileName}.map`];
					if (mapFile) mapFile.source = text;
					// `sourcemap: "inline"`: the map is the last line of the chunk.
					else file.code = code.replace(/(\n\/\/# sourceMappingURL=data:[^,\n]*,)\S*\s*$/, (_, start) => start + Buffer.from(text).toString("base64"));
				}
			},
		},
	};
}
