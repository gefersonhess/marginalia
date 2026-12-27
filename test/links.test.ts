import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { linksIn, linkTo, targetOf } from "../links.ts";

const ID = "0190aa11-22bb-7ccc-8ddd-0123456789ab";
const THREAD = "0190aa11-22bb-7ccc-8ddd-ba9876543210";

describe("a link's address", () => {
	it("names a document, or a thread in it", () => {
		assert.deepEqual(targetOf(`marginalia:${ID}`), { document: ID, thread: null });
		assert.deepEqual(targetOf(`marginalia:${ID}/${THREAD}`), { document: ID, thread: THREAD });
	});

	for (const address of ["https://pi.dev", "marginalia:", "marginalia:a/b/c", "marginalia:a?b", "undefined"])
		it(`is not ${address}`, () => assert.equal(targetOf(address), undefined));
});

describe("links in a text", () => {
	for (const name of ["Job queue", "A [draft] of `x`", "5 * 3 * 2 \\ _all_ <b> & ~~c~~ | d", "Why ![me](x)?"])
		it(`reads back what it wrote: ${name}`, () => {
			const [link, ...more] = linksIn(linkTo(name, { document: ID, thread: THREAD }));
			assert.deepEqual([link?.words, link?.document, link?.thread, more.length], [name, ID, THREAD, 0]);
		});

	it("come with the words around them, as people read them", () => {
		const link = linkTo("Retries", { document: ID, thread: null });
		const [first, second] = linksIn(
			`# Queue\n\n- one\n- See **the ${link}** first.\n\n${"long word ".repeat(40)}${link}`,
		);
		assert.deepEqual([first?.before, first?.after], ["one See the ", " first."]);
		assert.ok(second?.before.startsWith("…") && second.before.endsWith("word ") && second.before.length < 125);
	});

	it("are not in code", () => {
		assert.deepEqual(linksIn(`\`[a](marginalia:${ID})\`\n\n\`\`\`\n[a](marginalia:${ID})\n\`\`\``), []);
	});
});
