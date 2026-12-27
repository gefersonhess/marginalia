import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { caretIn, merge } from "../merge.ts";

const BASE = "# Queue\n\nJobs retry three times. A person looks after.\n\n- one\n- two";
const together = (mine: string, theirs: string, base = BASE) => {
	const pieces = merge(base, mine, theirs);
	return pieces.some(({ text }) => text === undefined) ? undefined : pieces.map(({ text }) => text).join("");
};
const clashesIn = (mine: string, theirs: string, base = BASE) =>
	merge(base, mine, theirs)
		.filter(({ text }) => text === undefined)
		.map((piece) => [piece.mine, piece.theirs]);

describe("two people's changes", () => {
	it("combine when they are in different sentences or lines", () => {
		assert.equal(
			together(BASE.replace("three", "five"), BASE.replace("A person", "Ana").replace("- two", "- two\n- three")),
			"# Queue\n\nJobs retry five times. Ana looks after.\n\n- one\n- two\n- three",
		);
	});

	it("combine a new paragraph with a change to the one before it", () => {
		assert.equal(together("One.\n\nMore.", "Uno.", "One."), "Uno.\n\nMore.");
		assert.equal(together("Uno.", "Zero.\n\nOne.", "One."), "Zero.\n\nUno.");
	});

	it("take the same change once", () => {
		const both = BASE.replace("three", "five");
		assert.equal(together(both, both), both);
	});

	it("clash on one sentence, and on two additions at the same place", () => {
		assert.deepEqual(clashesIn(BASE.replace("three", "five"), BASE.replace("three", "ten")), [
			["Jobs retry five times.", "Jobs retry ten times."],
		]);
		assert.deepEqual(clashesIn("One.\n\nMine.", "One.\n\nTheirs.", "One."), [["\n\nMine.", "\n\nTheirs."]]);
		assert.deepEqual(clashesIn("", "One. Two!", "One. Two."), [["", "One. Two!"]]);
	});

	it("keep every word of mine in the pieces, whatever theirs is", () => {
		for (const mine of ["", "Short", BASE.replace("- one\n", ""), `Intro\r\n\r\n${BASE}\n`])
			for (const theirs of ["", BASE, `${BASE}\n\nEnd.`, "Other"])
				assert.equal(
					merge(BASE, mine, theirs)
						.map((piece) => piece.mine)
						.join(""),
					mine,
				);
	});

	it("keep the caret at its words", () => {
		const mine = BASE.replace("three", "five");
		const pieces = merge(BASE, mine, `Intro.\n\n${BASE}`);
		const text = pieces.map((piece) => piece.text).join("");
		assert.equal(text.slice(caretIn(pieces, mine.indexOf(" times"))).slice(0, 6), " times");
		assert.equal(caretIn(pieces, mine.length), text.length);
	});
});
