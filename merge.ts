import { diffArrays } from "diff";
import type { Range } from "./words.ts";

/** A stretch of a text two people changed. `text` is what both changes together make, or undefined when they clash. */
export type Piece = { readonly mine: string; readonly theirs: string; readonly text: string | undefined };

type Change = Range & { readonly now: readonly string[] };

/** A sentence, the rest of a line, or the space between: changes to different ones combine. */
const PASSAGE = /\s+|\S(?:[^\n]*?[.!?](?=\s|$)|[^\n]*)/g;

export function merge(base: string, mine: string, theirs: string): readonly Piece[] {
	const before = passagesOf(base);
	const ours = changesTo(before, mine);
	const others = changesTo(before, theirs);
	const pieces: Piece[] = [];
	let at = 0;
	const keep = (to: number) => {
		const text = before.slice(at, to).join("");
		if (text !== "") pieces.push({ mine: text, theirs: text, text });
		at = to;
	};
	while (ours.length > 0 || others.length > 0) {
		const group = { mine: [] as Change[], theirs: [] as Change[] };
		const isFirst = others[0] === undefined || (ours[0] !== undefined && isBefore(ours[0], others[0]));
		let range: Range = (isFirst ? ours : others)[0]!;
		for (;;) {
			const [from, into] = clashes(ours[0], range)
				? [ours, group.mine]
				: clashes(others[0], range)
					? [others, group.theirs]
					: [undefined, undefined];
			if (from === undefined) break;
			const next = from.shift()!;
			into.push(next);
			range = { start: Math.min(range.start, next.start), end: Math.max(range.end, next.end) };
		}
		keep(range.start);
		const [my, their] = [changed(before, range, group.mine), changed(before, range, group.theirs)];
		const isAgreed = my === their || group.theirs.length === 0;
		pieces.push({
			mine: my,
			theirs: their,
			text: isAgreed ? my : group.mine.length === 0 ? their : undefined,
		});
		at = range.end;
	}
	keep(before.length);
	return pieces;
}

/** Where a caret at `at` in my text is once the pieces are put together. */
export function caretIn(pieces: readonly Piece[], at: number): number {
	let read = 0;
	let written = 0;
	for (const { mine, text = "" } of pieces) {
		if (at <= read + mine.length) return written + (text === mine ? at - read : text.length);
		read += mine.length;
		written += text.length;
	}
	return written;
}

const passagesOf = (text: string): readonly string[] => text.match(PASSAGE) ?? [];

const isBefore = (a: Range, b: Range) => a.start < b.start || (a.start === b.start && a.end < b.end);

function clashes(change: Change | undefined, { start, end }: Range): boolean {
	if (change === undefined) return false;
	return (change.start < end && start < change.end) || (change.start === start && change.end === end);
}

function changesTo(before: readonly string[], text: string): Change[] {
	const changes: Change[] = [];
	let at = 0;
	let open: { start: number; now: string[] } | undefined;
	const close = () => {
		if (open !== undefined) changes.push({ start: open.start, end: at, now: open.now });
		open = undefined;
	};
	for (const { added, removed, value } of diffArrays([...before], [...passagesOf(text)])) {
		if (!added && !removed) close();
		else open ??= { start: at, now: [] };
		if (added) open?.now.push(...value);
		else at += value.length;
	}
	close();
	return changes;
}

function changed(before: readonly string[], { start, end }: Range, changes: readonly Change[]): string {
	let at = start;
	let text = "";
	for (const change of changes) {
		text += before.slice(at, change.start).join("") + change.now.join("");
		at = change.end;
	}
	return text + before.slice(at, end).join("");
}
