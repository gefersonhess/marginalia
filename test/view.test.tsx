import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, withTicks } from "@earendil-works/pi-roam/v1";
import { type BoardId, BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { type DocumentId, DocumentKind, DocumentView } from "../contract.ts";
import { documentText } from "../text.ts";

const TEXT = `# Queue

Failed jobs are retried five times. Then a person looks at them.

Every job **must** be safe to run twice.

\`\`\`mermaid
flowchart LR
  A["Job"] --> B["Worker"]
\`\`\`

Done.`;

async function opened(options: ComponentPageOptions = {}, markdown = TEXT) {
	const page = await componentPage({ viewport: { width: 1300, height: 900, phone: false }, ...options });
	const document = await page.make(DocumentKind, { name: "Queue", input: { markdown } });
	page.show(document, DocumentView);
	await page.screen.findByText(/Failed jobs/);
	return { page, document };
}

/** The document as its page's person holds it, to act beside the page. */
async function held(page: ComponentPage, document: DocumentId) {
	const ref = await page.host.get(DocumentKind.contract, { workspace: page.team, thing: document }, context);
	const [comment, write] = [withTicks(ref, "comment"), withTicks(ref, "write")];
	assert.ok(comment !== undefined && write !== undefined);
	return { comment, write };
}

/** Selects `words` with the mouse. */
async function select(page: ComponentPage, words: string, root: ParentNode = document) {
	const walker = document.createTreeWalker(root as Node, NodeFilter.SHOW_TEXT);
	let node = walker.nextNode();
	while (node !== null && !node.textContent?.includes(words)) node = walker.nextNode();
	assert.ok(node !== null, `"${words}" is not on the page`);
	node.parentElement!.scrollIntoView({ block: "center" });
	const range = document.createRange();
	const start = node.textContent!.indexOf(words);
	range.setStart(node, start);
	range.setEnd(node, start + words.length);
	const box = range.getBoundingClientRect();
	const y = box.top + box.height / 2;
	await page.user.mouse.move({ x: box.left + 0.5, y });
	await page.user.mouse.down();
	await page.user.mouse.move({ x: box.right - 0.5, y });
	await page.user.mouse.up();
	await waitFor(() => assert.equal(document.getSelection()?.toString(), words));
}

async function rowsOf(page: ComponentPage, document: DocumentId) {
	const ref = await page.host.get(DocumentKind.contract, { workspace: page.team, thing: document }, context);
	return (await until(ref.comments!, () => true, context)).rows;
}

const button = (page: ComponentPage, name: string | RegExp) => page.screen.findByRole("button", { name });
const press = async (page: ComponentPage, name: string | RegExp) => page.user.click(await button(page, name));
const pick = async (page: ComponentPage, name: string) =>
	page.user.click(within(await page.screen.findByRole("toolbar")).getByRole("button", { name }));
const openThread = () => document.querySelector<HTMLElement>("section[data-card]")!;
/** Waits until the open thread says `words`: Markdown may draw them in several elements. */
const says = (words: string) => waitFor(() => assert.ok(openThread()?.textContent.includes(words)));
const write = async (page: ComponentPage, label: RegExp | string, text: string) =>
	page.user.type(await page.screen.findByLabelText(label), text);

async function started(page: ComponentPage, document: DocumentId, quote: string, body = `About ${quote}`) {
	const acting = await held(page, document);
	const { text } = documentText(TEXT);
	const start = text.indexOf(quote);
	const made = await acting.comment.startThread({ version: 1, start, end: start + quote.length, body }, context);
	return { discussion: acting.comment, ...made };
}

describe("a thread", () => {
	it("starts on words selected with the mouse, and takes a reply on the same level", async () => {
		const { page } = await opened();
		await select(page, "five times");
		await pick(page, "Comment");
		await write(page, "New thread", "Why five?");
		await press(page, "Start thread");
		await page.screen.findByText("Why five?");
		assert.equal(document.querySelector("article [data-marks]")?.textContent, "five times");
		await press(page, "Reply to this thread");
		await write(page, "Reply to this thread", "It was enough.");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await page.screen.findByText("It was enough.");
		assert.equal(within(openThread()).queryByText(/Side thread,/), null);
	});

	for (const [action, field] of [
		["Comment", "New thread"],
		["Ask agent", "Your question"],
	] as const) {
		it(`keeps the reader at the words in a long text: ${action}`, async () => {
			const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of a long text.`).join("\n\n");
			const { page } = await opened({}, `Failed jobs.\n\n${filler}\n\nThe very last words.\n\n${filler}`);
			await select(page, "last words");
			const words = page.screen.getByText(/The very/);
			const { top } = words.getBoundingClientRect();
			await pick(page, action);
			const input = await page.screen.findByLabelText(field);
			await waitFor(() => assert.equal(document.activeElement, input));
			await page.loaded();
			assert.ok(Math.abs(words.getBoundingClientRect().top - top) < 2, "the text stays where it was");
			const box = input.getBoundingClientRect();
			assert.ok(box.top >= 0 && box.bottom <= innerHeight, "the field is in view");
		});
	}

	it("gets a side thread, on words of a comment, that folds and resolves into its summary", async () => {
		const { page, document: id } = await opened();
		const { discussion, thread } = await started(page, id, "five times", "Too few for a provider that is down.");
		await press(page, /1 comment|Reply/);
		await select(page, "a provider", openThread());
		await pick(page, "Side thread");
		await write(page, /Start a side thread on/, "Which one?");
		await press(page, "Start a side thread");
		await page.screen.findByText("Which one?");
		await press(page, "Resolve");
		await page.screen.findByText(/Side thread resolved/);
		await waitFor(() => assert.equal(page.screen.queryByText("Which one?"), null));
		const [first] = await rowsOf(page, id);
		await discussion.resolve({ level: first!.comment, summary: "All of them." }, context);
		await page.screen.findByText("All of them.");
		await press(page, "Show 1 comment");
		await page.screen.findByText("Which one?");
		assert.equal(openThread().dataset.card, thread);
	});

	it("shows its summary in the text once resolved, and opens again from it", async () => {
		const { page, document: id } = await opened();
		const { thread } = await started(page, id, "five times");
		await press(page, /Reply/);
		await press(page, "Resolve thread");
		const title = page.screen.getByRole("heading", { name: "Queue" });
		const { top } = title.getBoundingClientRect();
		await page.screen.findByText(/The agent can only be asked in a document that lives in a session/);
		assert.equal(title.getBoundingClientRect().top, top, "a refusal moves no text");
		await press(page, "Write summary");
		await write(page, "Summary", "Five it is.");
		await press(page, "Save summary");
		const box = await waitFor(() => {
			const found = document.querySelector<HTMLElement>(`article [data-summary="${thread}"]`);
			assert.ok(found?.textContent.includes("Five it is."));
			assert.equal(found?.querySelector("textarea"), null);
			return found!;
		});
		assert.equal(document.querySelector("section[data-card]"), null);
		await page.user.click(within(box).getByRole("button", { name: "1 comment" }));
		await says("About five times");
		await press(page, "Reopen thread");
		await waitFor(() => assert.equal(document.querySelector(`[data-summary="${thread}"]`), null));
	});

	it("starts on a diagram as a whole", async () => {
		const { page } = await opened();
		const button = await page.screen.findByRole("button", { name: "Comment on this diagram" });
		await page.user.hover(button);
		await page.user.click(button);
		await write(page, "New thread", "Where does it fail?");
		await press(page, "Start thread");
		await waitFor(() => assert.equal(openThread().getAttribute("aria-label"), "the diagram"));
		await says("Where does it fail?");
	});

	it("sits under its paragraph when there is no room beside the text", async () => {
		const { page, document: id } = await opened({ viewport: { width: 700, height: 900, phone: false } });
		await started(page, id, "five times");
		await press(page, /Reply/);
		await says("About five times");
		assert.ok(openThread().closest("article"));
	});
});

describe("an imported discussion", () => {
	it("shows its people as imported, and copies a thread's id as the files have it", async () => {
		const files = [
			{
				path: "discussion.yaml",
				content:
					"document: ef56\ntitle: Queue\nversions:\n  - version: 1\n    author: Maya\n    timestamp: 2026-12-25T10:00:00Z\n",
			},
			{ path: "document.md", content: `${TEXT}\n` },
			{
				path: "threads/five-times-ab12.yaml",
				content:
					"thread: ab12\nselected_text: five times\nstarted_in: 1\nlog:\n  - id: cd34\n    type: comment\n" +
					"    author: Maya\n    timestamp: 2026-12-25T10:02:00Z\n    text: Why five?\n",
			},
		];
		const page = await componentPage({ viewport: { width: 1300, height: 900, phone: false } });
		page.show(await page.make(DocumentKind, { name: "Queue", input: { files } }), DocumentView);
		await press(page, /Maya Why five/);
		await says("Why five?");
		within(openThread()).getByText("imported");
		const copied: string[] = [];
		navigator.clipboard.writeText = async (text) => void copied.push(text);
		await press(page, "Copy thread ID");
		await waitFor(() => assert.deepEqual(copied, ["ab12"]));
	});
});

describe("a canvas in a thread", () => {
	it("is a live board of the same place, which takes the mouse only while in use", async () => {
		const { page, document: id } = await opened();
		await started(page, id, "five times");
		await press(page, /Reply/);
		await press(page, "Reply to this thread");
		await press(page, "Add canvas");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		const frame = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-attached]");
			assert.ok(found?.querySelector("svg, canvas"));
			return found!;
		});
		const { attached } = (await rowsOf(page, id)).at(-1)!;
		assert.equal(frame.dataset.attached, attached);
		await page.host.get(BoardKind.contract, { workspace: page.team, thing: attached as BoardId }, context);
		assert.ok(frame.querySelector("[inert]"));
		await press(page, "Draw on this canvas");
		await waitFor(() => assert.equal(frame.querySelector("[inert]"), null));
	});
});

describe("the agent", () => {
	it("keeps a comment it can't be asked about, and says why", async () => {
		const { page, document: id } = await opened();
		await started(page, id, "five times");
		await press(page, /Reply/);
		await press(page, "Reply to this thread");
		await write(page, "Reply to this thread", "What do you think?");
		await page.user.click(await page.screen.findByRole("checkbox"));
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await page.screen.findByText("What do you think?");
		await page.screen.findByText(/The agent can only be asked in a document that lives in a session/);
	});
});

describe("versions", () => {
	it("say before a save which threads stay behind, and show them on the old text after", async () => {
		const { page, document: id } = await opened();
		await started(page, id, "five times");
		await press(page, "Edit text");
		const field = await page.screen.findByLabelText<HTMLTextAreaElement>("Document in Markdown");
		field.focus();
		const start = field.value.indexOf("five times");
		field.setSelectionRange(start, start + "five times".length);
		await page.user.keyboard("with a delay");
		await page.screen.findByText(/These threads stay with version 1.*five times/);
		await press(page, "Save as version 2");
		await press(page, /Thread on “five times”, changed in version 2/);
		await page.screen.findByText("Version 2 changed these words. Before:");
		await press(page, "Open version 1");
		await page.screen.findByText(/You're reading version 1/);
		assert.equal(document.querySelector("article [data-marks]")?.textContent, "five times");
	});

	it("stand beside a comment whose author read another one than the thread started in", async () => {
		const { page, document: id } = await opened();
		const said = (count: number) =>
			waitFor(() => assert.equal(openThread().querySelectorAll("[data-comment]").length, count));
		await started(page, id, "five times");
		await press(page, /Reply/);
		await press(page, "Reply to this thread");
		await write(page, "Reply to this thread", "On the first text.");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await said(2);
		await (await held(page, id)).write.save({ base: 1, markdown: `${TEXT}\n\nMore.` }, context);
		await press(page, "Open version 2");
		await press(page, "Reply to this thread");
		await write(page, "Reply to this thread", "On the second text.");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await said(3);
		assert.deepEqual(
			(await rowsOf(page, id)).map(({ version }) => version),
			[1, 1, 2],
		);
		const names = [...openThread().querySelectorAll("[data-comment]")].map(
			(comment) => comment.closest("article")!.querySelector("strong")!.textContent,
		);
		assert.deepEqual(
			names.map((name) => name.match(/, on version \d+$/)?.[0]),
			[undefined, undefined, ", on version 2"],
		);
	});

	it("tell a writer that someone saved meanwhile", async () => {
		const { page, document: id } = await opened();
		await press(page, "Edit text");
		await write(page, "Document in Markdown", "Mine. ");
		await (await held(page, id)).write.save({ base: 1, markdown: `${TEXT}\n\nMore.` }, context);
		await page.screen.findByText(/saved version 2 while you were editing/);
		const field = page.screen.getByLabelText<HTMLTextAreaElement>("Document in Markdown");
		assert.ok(field.value.includes("Mine. "), "what they wrote is kept");
	});
});

describe("a Participant", () => {
	it("discusses, but gets no way to edit the text or make a canvas", async () => {
		const { page } = await opened({ as: "participant" });
		await select(page, "five times");
		await pick(page, "Comment");
		await write(page, "New thread", "Why five?");
		await page.loaded();
		assert.equal(page.screen.queryByRole("button", { name: "Edit text" }), null);
		assert.equal(page.screen.queryByRole("button", { name: "Add canvas" }), null);
		await press(page, "Start thread");
		await page.screen.findByText("Why five?");
	});
});
