import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { Comparison } from "../words.ts";

const RETRIES =
	"Failed jobs are retried with a growing delay. After five attempts a job moves to a dead letter table, where it stays until someone looks at it.";
const PARAGRAPHS = [
	"Alpha beta gamma delta epsilon.",
	"One two three four five six seven eight.",
	"Nine ten eleven twelve thirteen fourteen.",
] as const;

const find = (text: string, quote: string) => {
	const start = text.indexOf(quote);
	assert.notEqual(start, -1, `"${quote}" is not in the text`);
	return { start, end: start + quote.length };
};

type Case = readonly [name: string, before: string, after: string, quote: string, want: string | null];

const CASES: readonly Case[] = [
	["text added before", RETRIES, `Every queue works the same way. ${RETRIES}`, "growing delay", "growing delay"],
	[
		"the rest of the paragraph rewritten",
		RETRIES,
		"Failed jobs are retried with a growing delay. A job that still fails after 24 hours moves to a dead letter table.",
		"dead letter table",
		"dead letter table",
	],
	[
		"words replaced",
		RETRIES,
		"Failed jobs are retried with a growing delay. A job that still fails after 24 hours moves to a dead letter table.",
		"five attempts",
		null,
	],
	["words deleted", RETRIES, "Failed jobs are retried.", "dead letter table", null],
	["everything rewritten", "Old words only.", "Nothing in common", "words", null],
	["only line breaks changed", "one two three\nfour five", "one two\nthree four five", "two three", "two\nthree"],
	[
		"a phrase moved alone",
		"Ordering is not a goal. Jobs run in any order.\nWorkers lease jobs from a table.",
		"Jobs run in any order.\nWorkers lease jobs from a table. Ordering is not a goal.",
		"Ordering is not a goal",
		"Ordering is not a goal",
	],
	[
		"two words moved with their paragraph",
		PARAGRAPHS.join("\n"),
		[PARAGRAPHS[1], PARAGRAPHS[2], PARAGRAPHS[0]].join("\n"),
		"gamma delta",
		"gamma delta",
	],
	[
		"two words that only turn up elsewhere",
		"The old job runs now.\nKeep this line as it is.",
		"Keep this line as it is.\nStart the old job",
		"old job",
		null,
	],
	["a typo fixed", "The queue acknowleges the job.", "The queue acknowledges the job.", "acknowleges", "acknowledges"],
	[
		"one word of several changed",
		"Ordering is not a goal here.",
		"Ordering is never a goal here.",
		"Ordering is not a goal",
		"Ordering is never a goal",
	],
	["a word inserted", "Handlers must retry it.", "Handlers must not retry it.", "must retry", "must not retry"],
	[
		"half the words changed",
		"After five attempts it stops.",
		"After twelve attempts it stops.",
		"five attempts",
		null,
	],
	["a number changed", "Done by 2026 at last.", "Done by 2027 at last.", "2026", null],
	["part of a word", "a subscription ends", "now a subscription ends", "script", "script"],
	["after an emoji", "🎉 done and dusted", "well 🎉 done and dusted", "dusted", "dusted"],
];

describe("words carried into a new text", () => {
	for (const [name, before, after, quote, want] of CASES) {
		it(name, () => {
			const { range, found } = new Comparison(before, after).carry(find(before, quote));
			assert.equal(found, want !== null);
			assert.equal(after.slice(range.start, range.end), want ?? "");
		});
	}

	it("keeps the same one of two equal words", () => {
		const before = "the lease ends and the lease starts";
		const after = `Note: ${before}`;
		const start = before.lastIndexOf("lease");
		const { range } = new Comparison(before, after).carry({ start, end: start + 5 });
		assert.equal(range.start, after.lastIndexOf("lease"));
	});

	it("points lost words at the text before them", () => {
		const after = "Failed jobs are retried with a growing delay. Nothing else happens.";
		const { range } = new Comparison(RETRIES, after).carry(find(RETRIES, "five attempts"));
		assert.deepEqual(range, { start: after.indexOf(" Nothing"), end: after.indexOf(" Nothing") });
	});
});
