import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { headingsOf, sectionMoved } from "../outline.ts";
import { documentText } from "../text.ts";

const TEXT =
	"Intro.\n\n# Queue\n\nJobs.\n\n## Mail\n\nNews.\n\n### Weekly\n\nMondays.\n\n## Pay\n\nOnce.\n\n# End\n\nBye.";

function moved(text: string, words: string, by: -1 | 1) {
	const index = headingsOf(documentText(text)).findIndex((heading) => heading.words === words);
	const edit = sectionMoved(text, index, by);
	if (edit === undefined) return undefined;
	return { text: text.slice(0, edit.start) + edit.text + text.slice(edit.end), at: edit.select[0] };
}

describe("the outline", () => {
	it("lists the headings as they read, and none from code", () => {
		const text = "# The *big* one\n\n```\n# not this\n```\n\nSmaller\n---\n\n#### Deep";
		const headings = headingsOf(documentText(text));
		assert.deepEqual(
			headings.map(({ level, words, at }) => [level, words, text.slice(at, at + 4)]),
			[
				[1, "The big one", "# Th"],
				[2, "Smaller", "Smal"],
				[4, "Deep", "####"],
			],
		);
	});
});

describe("moving a section", () => {
	it("takes along what is under it, down and back up", () => {
		const down = moved(TEXT, "Mail", 1);
		assert.equal(
			down?.text,
			"Intro.\n\n# Queue\n\nJobs.\n\n## Pay\n\nOnce.\n\n## Mail\n\nNews.\n\n### Weekly\n\nMondays.\n\n# End\n\nBye.",
		);
		assert.ok(down.text.slice(down.at).startsWith("## Mail"));
		const up = moved(down.text, "Mail", -1);
		assert.equal(up?.text, TEXT);
		assert.ok(up.text.slice(up.at).startsWith("## Mail"));
	});

	it("stays in the section around it", () => {
		for (const [words, by] of [
			["Mail", -1],
			["Pay", 1],
			["Weekly", 1],
			["Weekly", -1],
			["End", 1],
		] as const)
			assert.equal(moved(TEXT, words, by), undefined, `${words} ${by}`);
	});

	it("keeps sections apart at the end of the text and without empty lines", () => {
		assert.equal(moved("# A\na\n# B\nb", "A", 1)?.text, "# B\nb\n\n# A\na");
		assert.equal(moved("# A\na\n\nB\n===\nb\n", "B", -1)?.text, "B\n===\nb\n\n# A\na\n");
	});
});
