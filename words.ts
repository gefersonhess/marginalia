import { diffArrays } from "diff";

export type Range = { readonly start: number; readonly end: number };

type Token = { readonly text: string; readonly start: number; readonly end: number };

const SURROUNDINGS = 4;
const UNIQUE_PHRASE = 3;
const CONTEXT_DISTANCE = 20;
const TOKEN = /[\p{L}\p{N}\p{M}_]+|[^\s\p{L}\p{N}\p{M}_]/gu;
const WORD = /[\p{L}\p{N}\p{M}_]/u;
const DIGIT = /\p{N}/u;

const tokensOf = (text: string): readonly Token[] =>
	Array.from(text.matchAll(TOKEN), (match) => ({
		text: match[0],
		start: match.index,
		end: match.index + match[0].length,
	}));

/** Two versions of a text, compared word by word. */
export class Comparison {
	readonly #before: readonly Token[];
	readonly #after: readonly Token[];
	readonly #match = new Map<number, number>();

	constructor(before: string, after: string) {
		this.#before = tokensOf(before);
		this.#after = tokensOf(after);
		let from = 0;
		let to = 0;
		const changes = diffArrays(
			this.#before.map((token) => token.text),
			this.#after.map((token) => token.text),
		);
		for (const { added, removed, value } of changes) {
			if (!added && !removed) for (const i of value.keys()) this.#match.set(from + i, to + i);
			if (!added) from += value.length;
			if (!removed) to += value.length;
		}
	}

	/** Where `range`'s words are after the change, or the closest text left when they are gone. */
	carry(range: Range): { readonly range: Range; readonly found: boolean } {
		const first = this.#before.findIndex((token) => token.end > range.start && token.start < range.end);
		const last = this.#before.findLastIndex((token) => token.end > range.start && token.start < range.end);
		if (first < 0) return { range: this.#nearest(0), found: false };
		const at = this.#stayed(first, last) ?? this.#moved(first, last);
		if (at !== undefined) return { range: this.#shifted(range, first, last, at), found: true };
		const edited = this.#edited(first, last);
		if (edited !== undefined) return { range: edited, found: true };
		return { range: this.#nearest(first), found: false };
	}

	#stayed(first: number, last: number): number | undefined {
		const at = this.#match.get(first);
		if (at === undefined) return undefined;
		for (let i = first; i <= last; i++) if (this.#match.get(i) !== at + i - first) return undefined;
		return at;
	}

	#shifted(range: Range, first: number, last: number, at: number): Range {
		return {
			start: this.#after[at]!.start + Math.max(0, range.start - this.#before[first]!.start),
			end: this.#after[at + last - first]!.end - Math.max(0, this.#before[last]!.end - range.end),
		};
	}

	#moved(first: number, last: number): number | undefined {
		let best: { at: number; score: number } | undefined;
		let found = 0;
		for (let at = 0; at + last - first < this.#after.length; at++) {
			if (!this.#sameWords(first, last, at)) continue;
			found++;
			const score = this.#sharedContext(first, last, at);
			if (best === undefined || score > best.score) best = { at, score };
		}
		if (best === undefined) return undefined;
		const words = this.#before.slice(first, last + 1).filter((token) => WORD.test(token.text)).length;
		return best.score >= SURROUNDINGS || (found === 1 && words >= UNIQUE_PHRASE) ? best.at : undefined;
	}

	#sameWords(first: number, last: number, at: number): boolean {
		for (let i = first; i <= last; i++) if (this.#before[i]!.text !== this.#after[at + i - first]!.text) return false;
		return true;
	}

	#sharedContext(first: number, last: number, at: number): number {
		const isSame = (i: number, j: number) => {
			const word = this.#before[i]?.text;
			return word !== undefined && word === this.#after[j]?.text;
		};
		let before = 0;
		while (before < CONTEXT_DISTANCE && isSame(first - 1 - before, at - 1 - before)) before++;
		let after = 0;
		while (after < CONTEXT_DISTANCE && isSame(last + 1 + after, at + last - first + 1 + after)) after++;
		return before + after;
	}

	#edited(first: number, last: number): Range | undefined {
		const span = this.#replacement(first, last);
		if (span === undefined) return undefined;
		const [from, to] = span;
		const keptAt = (i: number) => {
			const at = this.#match.get(i);
			return at !== undefined && at >= from && at <= to ? at : undefined;
		};
		const used = new Set<number>();
		for (let i = first; i <= last; i++) {
			const at = keptAt(i);
			if (at !== undefined) used.add(at);
		}
		let words = 0;
		let kept = 0;
		for (let i = first; i <= last; i++) {
			const { text } = this.#before[i]!;
			if (!WORD.test(text)) continue;
			words++;
			if (keptAt(i) !== undefined) {
				kept++;
				continue;
			}
			for (let at = from; at <= to; at++) {
				if (used.has(at) || !isRespelled(text, this.#after[at]!.text)) continue;
				used.add(at);
				kept++;
				break;
			}
		}
		return kept * 2 > words ? { start: this.#after[from]!.start, end: this.#after[to]!.end } : undefined;
	}

	#replacement(first: number, last: number): readonly [number, number] | undefined {
		const inside: number[] = [];
		for (let i = first; i <= last; i++) {
			const at = this.#match.get(i);
			if (at !== undefined) inside.push(at);
		}
		const low = inside[0];
		const high = inside.at(-1);
		const previous = this.#match.get(first - 1);
		const next = this.#match.get(last + 1);
		const from = first === 0 ? 0 : previous === undefined ? low : previous + 1;
		const to = last === this.#before.length - 1 ? this.#after.length - 1 : next === undefined ? high : next - 1;
		if (from === undefined || to === undefined || to < from) return undefined;
		const isTooLong = to - from + 1 > 2 * (last - first + 1) + SURROUNDINGS;
		if (!isTooLong) return [from, to];
		return low === undefined || high === undefined ? undefined : [low, high];
	}

	#nearest(first: number): Range {
		for (let i = first - 1; i >= 0; i--) {
			const at = this.#match.get(i);
			if (at !== undefined) return { start: this.#after[at]!.end, end: this.#after[at]!.end };
		}
		return { start: 0, end: 0 };
	}
}

/** Numbers never count as respelled: 2026 and 2027 say different things. */
function isRespelled(before: string, after: string): boolean {
	if (DIGIT.test(before + after)) return false;
	return editDistance(before, after) <= Math.floor(Math.max(before.length, after.length) / 4);
}

function editDistance(a: string, b: string): number {
	let row = Array.from({ length: b.length + 1 }, (_, i) => i);
	for (let i = 0; i < a.length; i++) {
		const next = [i + 1];
		for (let j = 0; j < b.length; j++)
			next.push(Math.min(row[j]! + (a[i] === b[j] ? 0 : 1), row[j + 1]! + 1, next[j]! + 1));
		row = next;
	}
	return row[b.length]!;
}
