import { type DocumentText, documentText } from "./text.ts";
import type { Edit } from "./typing.ts";

/** A heading of a document. `start` is its place in the text people read, and `at` in the Markdown. */
export type Heading = {
	readonly level: number;
	readonly words: string;
	readonly start: number;
	readonly at: number;
};

export function headingsOf({ blocks }: DocumentText): readonly Heading[] {
	return blocks.flatMap((block) => {
		const level = block.kind === "prose" ? /^h([1-6])$/.exec(block.element.tagName)?.[1] : undefined;
		if (block.kind !== "prose" || level === undefined) return [];
		const at = block.element.position?.start.offset ?? 0;
		return [{ level: Number(level), words: block.text.trim(), start: block.start, at }];
	});
}

/** The heading of the section that `headings[index]`'s section can change places with, `by` one up or down. */
export function neighbour(headings: readonly Heading[], index: number, by: -1 | 1): number | undefined {
	const { level } = headings[index]!;
	for (let i = index + by; headings[i] !== undefined && headings[i]!.level >= level; i += by)
		if (headings[i]!.level === level) return i;
	return undefined;
}

/** Moves a heading, with all that is under it, past the section before or after it. */
export function sectionMoved(markdown: string, index: number, by: -1 | 1): Edit | undefined {
	const headings = headingsOf(documentText(markdown));
	const other = headings[index] === undefined ? undefined : neighbour(headings, index, by);
	if (other === undefined) return undefined;
	const lineOf = (at: number) => markdown.lastIndexOf("\n", at - 1) + 1;
	const [first, second] = [Math.min(index, other), Math.max(index, other)];
	const { level } = headings[index]!;
	const start = lineOf(headings[first]!.at);
	const middle = lineOf(headings[second]!.at);
	const next = headings.find((heading, i) => i > second && heading.level <= level);
	const end = next === undefined ? markdown.length : lineOf(next.at);
	const [above, gap] = split(markdown.slice(start, middle));
	const [below, rest] = split(markdown.slice(middle, end));
	const text = below + parted(gap) + above + (next === undefined ? rest : parted(rest));
	const at = start + (by === 1 ? below.length + parted(gap).length : 0);
	return { start, end, text, select: [at, at] };
}

function split(section: string): readonly [string, string] {
	const words = section.trimEnd();
	return [words, section.slice(words.length)];
}

/** With an empty line, so that what now comes before a heading doesn't become part of it. */
const parted = (gap: string) => (/\n[ \t]*\n/.test(gap) ? gap : "\n\n");
