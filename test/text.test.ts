import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { documentText, titleOf } from "../text.ts";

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
