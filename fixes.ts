import type { Fix } from "./contract.ts";
import { Comparison, type Range } from "./words.ts";

type Placed = Range & { readonly fix: Fix };

/** Where the words of `fixes` are in `markdown`, changed from `before`. A fix whose words aren't as they were is left out. */
export function placed(fixes: readonly Fix[], before: string, markdown: string): readonly Placed[] {
	const comparison = new Comparison(before, markdown);
	const found: Placed[] = [];
	for (const fix of fixes) {
		if (fix.isStale) continue;
		const { range, found: isThere } = comparison.carry(fix);
		const isFree = found.every((other) => other.end <= range.start || range.end <= other.start);
		if (isThere && isFree && markdown.slice(range.start, range.end) === fix.before) found.push({ fix, ...range });
	}
	return found;
}

export function fixed(markdown: string, places: readonly Placed[]): string {
	return places
		.toSorted((a, b) => b.start - a.start)
		.reduce((text, { start, end, fix }) => text.slice(0, start) + fix.after + text.slice(end), markdown);
}
