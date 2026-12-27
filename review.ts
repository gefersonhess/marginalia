import type { Place } from "./contract.ts";
import type { Discussion } from "./discussion.ts";
import type { DocumentText } from "./text.ts";
import { oneLine } from "./text.ts";
import { Comparison } from "./words.ts";

export type Reviewed = {
	readonly id: string;
	readonly place: Place;
	readonly words: "same" | "edited" | "gone";
	/** Whether to suggest that the thread leaves the text: it is settled, and what it was about isn't there now. */
	readonly isDone: boolean;
};

/** What a new text does to the words of each thread in the newest version. */
export function review(doc: Discussion, now: DocumentText, next: DocumentText): readonly Reviewed[] {
	const comparison = new Comparison(now.text, next.text);
	const wordsAfter = (place: Place): Reviewed["words"] => {
		if (place.quote === null) return "gone";
		const { range, found } = comparison.carry(place);
		if (!found) return "gone";
		return oneLine(next.text.slice(range.start, range.end)) === place.quote ? "same" : "edited";
	};
	return doc.threadsIn(doc.latest).map(({ id, place }) => {
		const words = wordsAfter(place);
		return { id, place, words, isDone: doc.isResolved(id) && words !== "same" };
	});
}

/** The threads whose words a new text changes now, not in an earlier version. */
export const touched = (reviewed: readonly Reviewed[]): readonly string[] =>
	reviewed.filter(({ place, words }) => place.quote !== null && words !== "same").map(({ id }) => id);
