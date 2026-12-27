import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { documentText, sourceRange, titleOf } from "../text.ts";

describe("a document's text", () => {
	it("is what its readers see, a block to a line", () => {
		const { text, blocks } = documentText("# Queue *v2*\n\nJobs `run` [here](https://a.dev).\n\n- one\n- two");
		assert.equal(text, "Queue v2\nJobs run here.\n\none\ntwo\n");
		assert.deepEqual(
			blocks.map((block) => text.slice(block.start, block.start + block.text.length)),
			blocks.map((block) => block.text),
		);
	});

	it("has a Mermaid fence as a diagram, its source the text", () => {
		const { blocks } = documentText("Flow:\n\n```mermaid\ngraph TD\n  A --> B\n```\n\n```js\nrun()\n```");
		assert.deepEqual(
			blocks.map(({ kind, text }) => [kind, text]),
			[
				["prose", "Flow:"],
				["diagram", "graph TD\n  A --> B"],
				["prose", "run()\n"],
			],
		);
	});

	it("shows raw HTML as words", () => {
		assert.equal(documentText("<script>alert(1)</script>").text, "<script>alert(1)</script>");
	});

	it("reads its title from the first heading", () => {
		assert.equal(titleOf(documentText("Intro\n\n## Goals")), "Goals");
		assert.equal(titleOf(documentText("Intro")), undefined);
	});
});

describe("the Markdown behind words as people read them", () => {
	const written = (markdown: string, words: string) => {
		const text = documentText(markdown);
		const start = text.text.indexOf(words);
		const range = sourceRange(markdown, text, { start, end: start + words.length });
		return range && markdown.slice(range.start, range.end);
	};

	for (const [what, markdown, words, source] of [
		["plain words", "# Queue\n\nJobs retry teh job.", "teh", "teh"],
		["words inside marks", "It **must be** safe.", "must", "must"],
		["words across marks", "It **must be** safe.", "be safe", "**must be** safe"],
		["words in a list", "- one\n- two *three*", "two", "two"],
		["code", "Run `npm test` now.", "npm", "`npm test`"],
		["an escaped sign", "Costs 5\\* now", "5*", "Costs 5\\* now"],
		["a link", "See [the docs](https://a.b) now.", "docs", "docs"],
		["a table's cell", "| a | b |\n|---|---|\n| x | yy |", "yy", "yy"],
	] as const) {
		it(`is found for ${what}`, () => assert.equal(written(markdown, words), source));
	}
});
