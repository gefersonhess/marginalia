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
import { markdownField } from "./markdown-field.ts";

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
/** The mark in the margin of the only thread. */
const MARK = /^(Open|Resolved), \d+ comments?/;
/** Waits until the open thread says `words`: Markdown may draw them in several elements. */
const says = (words: string) => waitFor(() => assert.ok(openThread()?.textContent.includes(words)));
const write = async (page: ComponentPage, label: RegExp | string, text: string) =>
	page.user.type(await page.screen.findByLabelText(label), text);

const say = async (page: ComponentPage, label: RegExp | string, text: string) => {
	await page.user.click((await markdownField(page, label)).host);
	await page.user.keyboard(text);
};
const field = (page: ComponentPage) => markdownField(page, "Document in Markdown");

/** As a paste over all of it would. */
async function replaceIn(area: HTMLTextAreaElement, text: string) {
	area.focus();
	area.select();
	document.execCommand("insertText", false, text);
	await waitFor(() => assert.equal(area.value, text));
}

/** Writes `markdown` as the reader's draft, and waits until it is kept. */
async function editTo(page: ComponentPage, markdown: string) {
	await press(page, "Edit text");
	await (await field(page)).write(markdown);
	await page.screen.findByText("Saved. Only you see it.");
}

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
		await say(page, "New thread", "Why five?");
		await press(page, "Start thread");
		await page.screen.findByText("Why five?");
		assert.equal(document.querySelector("article [data-marks]")?.textContent, "five times");
		await press(page, "Reply to this thread");
		await say(page, "Reply to this thread", "It was enough.");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await says("It was enough.");
		assert.equal(openThread().querySelector("[data-side]"), null);
	});

	for (const [action, inputOf] of [
		["Comment", async (page: ComponentPage) => (await markdownField(page, "New thread")).host],
		["Ask agent", (page: ComponentPage) => page.screen.findByLabelText("Your question")],
	] as const) {
		it(`keeps the reader at the words in a long text: ${action}`, async () => {
			const filler = Array.from({ length: 40 }, (_, i) => `Paragraph ${i} of a long text.`).join("\n\n");
			const { page } = await opened({}, `Failed jobs.\n\n${filler}\n\nThe very last words.\n\n${filler}`);
			await select(page, "last words");
			const words = page.screen.getByText(/The very/);
			const { top } = words.getBoundingClientRect();
			await pick(page, action);
			const input = await inputOf(page);
			await waitFor(() => assert.equal(document.activeElement, input));
			await page.loaded();
			await page.user.keyboard("Typed");
			await waitFor(() =>
				assert.match(input.shadowRoot?.textContent ?? (input as HTMLTextAreaElement).value, /Typed/),
			);
			assert.ok(Math.abs(words.getBoundingClientRect().top - top) < 2, "the text stays where it was");
			const box = input.getBoundingClientRect();
			assert.ok(box.top >= 0 && box.bottom <= innerHeight, "the field is in view");
		});
	}

	it("gets a side thread, on words of a comment, that shows alone and resolves into its summary", async () => {
		const { page, document: id } = await opened();
		const { discussion, thread } = await started(page, id, "five times", "Too few for a provider that is down.");
		await discussion.reply({ level: thread, version: 1, body: "Another comment." }, context);
		await press(page, MARK);
		await says("Another comment.");
		await select(page, "a provider", openThread());
		await pick(page, "Side thread");
		await say(page, /Start a side thread on/, "Which one?");
		await press(page, "Start a side thread");
		await says("Which one?");
		await says("Too few for a provider that is down.");
		assert.ok(!openThread().textContent.includes("Another comment."), "the main thread is out of the way");
		await press(page, "Resolve");
		await says("No summary yet.");
		const [first] = await rowsOf(page, id);
		await discussion.resolve({ level: first!.comment, summary: "All of them." }, context);
		await says("All of them.");
		await says("Which one?");
		await press(page, "Main thread");
		await says("Another comment.");
		const step = await button(page, /All of them\. Side thread\. Resolved, 1 comment/);
		assert.equal(document.activeElement, step, "the reader is back at the side thread they left");
		assert.ok(!openThread().textContent.includes("Which one?"));
		assert.equal(openThread().dataset.card, thread);
	});

	it("leads back from a side thread in a side thread, one level or all the way", async () => {
		const { page, document: id } = await opened();
		const { discussion, thread, comment } = await started(page, id, "five times", "Top.");
		const { comment: inner } = await discussion.reply({ level: comment, version: 1, body: "Middle." }, context);
		await discussion.reply({ level: inner, version: 1, body: "Deepest." }, context);
		await discussion.resolve({ level: thread, summary: "Settled." }, context);
		await press(page, "Resolved, 3 comments, 2 side threads still open. On “five times”");
		await says("Settled.");
		assert.equal(openThread().querySelector("[data-side]"), null, "a resolved thread shows its summary only");
		await press(page, "2 side threads still open");
		await press(page, /Middle\. Side thread\. Open, 2 comments/);
		await press(page, /Deepest\. Side thread\. Open, 1 comment/);
		await says("Deepest.");
		await press(page, /Top\.$/);
		await button(page, /Deepest\. Side thread/);
		await press(page, /Deepest\. Side thread/);
		await press(page, "Main thread");
		await button(page, /Middle\. Side thread/);
	});

	it("shows its summary where it is once resolved, and opens again", async () => {
		const { page, document: id } = await opened();
		const { thread } = await started(page, id, "five times");
		await press(page, MARK);
		await press(page, "Resolve");
		const title = page.screen.getByRole("heading", { name: "Queue" });
		const { top } = title.getBoundingClientRect();
		await page.screen.findByText(/The agent can only be asked in a document that lives in a session/);
		assert.equal(title.getBoundingClientRect().top, top, "a refusal moves no text");
		await press(page, "Write summary");
		await write(page, "Summary", "Five it is.");
		await press(page, "Save summary");
		await waitFor(() => assert.equal(openThread().querySelector("textarea"), null));
		await says("Five it is.");
		assert.ok(!openThread().textContent.includes("About five times"));
		await press(page, "Show 1 comment");
		await says("About five times");
		await press(page, "Reopen");
		await waitFor(() => assert.equal(document.querySelector(`[data-summary="${thread}"]`), null));
	});

	it("starts on a diagram as a whole", async () => {
		const { page } = await opened();
		const button = await page.screen.findByRole("button", { name: "Comment on this diagram" });
		await page.user.hover(button);
		await page.user.click(button);
		await say(page, "New thread", "Where does it fail?");
		await press(page, "Start thread");
		await waitFor(() => assert.equal(openThread().getAttribute("aria-label"), "the diagram"));
		await says("Where does it fail?");
	});

	it("lies over the bottom of the text when there is no room beside it", async () => {
		const { page, document: id } = await opened({ viewport: { width: 390, height: 844, phone: true } });
		await started(page, id, "five times");
		const words = await waitFor(() => document.querySelector("article [data-marks]")!);
		const { top } = words.getBoundingClientRect();
		await press(page, MARK);
		await says("About five times");
		assert.equal(words.getBoundingClientRect().top, top, "the text stays where it was");
		const box = openThread().getBoundingClientRect();
		assert.ok(box.top > top && box.bottom <= innerHeight, "the thread is in view, below its words");
		assert.ok(document.documentElement.scrollWidth <= innerWidth, "nothing sticks out");
	});
});

describe("reading and discussing", () => {
	it("keeps a thread's words in sight above it on a phone, also while the reader goes through side threads", async () => {
		const text = Array.from({ length: 12 }, (_, i) => `Paragraph ${i} of a text.`).join("\n\n");
		const { page, document: id } = await opened(
			{ viewport: { width: 390, height: 844, phone: true } },
			`Failed jobs.\n\n${text}`,
		);
		const { comment: discussion } = await held(page, id);
		const start = documentText(`Failed jobs.\n\n${text}`).text.indexOf("Paragraph 6");
		const made = await discussion.startThread({ version: 1, start, end: start + 11, body: "Why six?" }, context);
		await discussion.reply({ level: made.comment, version: 1, body: "It is even." }, context);
		await press(page, MARK);
		await says("Why six?");
		const words = document.querySelector("article [data-marks]")!;
		await waitFor(() =>
			assert.ok(words.getBoundingClientRect().bottom <= openThread().getBoundingClientRect().top, "not hidden"),
		);
		const { top } = words.getBoundingClientRect();
		await press(page, /It is even\. Side thread/);
		await press(page, "Main thread");
		await button(page, /It is even\. Side thread/);
		assert.equal(words.getBoundingClientRect().top, top, "the text stays where it was");
	});

	it("marks threads beside their words, and lists them all without moving the text", async () => {
		const { page, document: id } = await opened();
		const { discussion, thread } = await started(page, id, "five times");
		await started(page, id, "must", "Why must it?");
		const [mark] = await waitFor(() => {
			const found = page.screen.getAllByRole("button", { name: MARK });
			assert.equal(found.length, 2);
			return found;
		});
		const words = document.querySelector("article [data-marks]")!;
		const middle = (element: Element) => {
			const { top, bottom } = element.getBoundingClientRect();
			return (top + bottom) / 2;
		};
		await waitFor(() => assert.ok(Math.abs(middle(mark!) - middle(words)) < 3, "the mark is at its words"));
		assert.equal(openThread(), null);
		await discussion.resolve({ level: thread, summary: "Five it is." }, context);
		const { x, y } = words.getBoundingClientRect();
		await press(page, "Discuss 1");
		await button(page, /five times.*Five it is\..*Resolved, 1 comment/);
		const now = words.getBoundingClientRect();
		assert.deepEqual([now.x, now.y], [x, y], "the text stays where it was");
		await press(page, /must.*Why must it\?.*Open, 1 comment/);
		await says("Why must it?");
		await press(page, "Read");
		await says("Why must it?");
	});

	it("shows the list in the text's place on a phone", async () => {
		const { page, document: id } = await opened({ viewport: { width: 390, height: 844, phone: true } });
		await started(page, id, "five times");
		await press(page, "Discuss 1");
		await press(page, /five times.*Open, 1 comment/);
		await says("About five times");
		assert.equal(page.screen.queryByText(/Failed jobs/), null);
		await press(page, "Read");
		await page.screen.findByText(/Failed jobs/);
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
		await press(page, MARK);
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
		await press(page, MARK);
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
		await press(page, MARK);
		await press(page, "Reply to this thread");
		await say(page, "Reply to this thread", "What do you think?");
		await page.user.click(await page.screen.findByRole("checkbox"));
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await says("What do you think?");
		await page.screen.findByText(/The agent can only be asked in a document that lives in a session/);
	});
});

describe("versions", () => {
	it("keep a thread the Editor kept beside its old text", async () => {
		const { page, document: id } = await opened();
		await started(page, id, "five times");
		await editTo(page, TEXT.replace("five times", "with a delay"));
		await press(page, "Publish…");
		await page.screen.findByText("Open, words gone");
		assert.equal(page.screen.getByRole("checkbox", { name: "Remove" }).getAttribute("aria-checked"), "false");
		await press(page, "Publish");
		await press(page, "Open, 1 comment. On “five times”. Changed in version 2");
		await page.screen.findByText("Version 2 changed these words. Before:");
		await press(page, "Open version 1");
		await page.screen.findByText(/You're reading version 1/);
		assert.equal(document.querySelector("article [data-marks]")?.textContent, "five times");
	});

	it("put a settled thread whose words went to the end, from where an Editor puts it back", async () => {
		const { page, document: id } = await opened();
		const { discussion, thread } = await started(page, id, "five times");
		await discussion.resolve({ level: thread, summary: "A delay is better." }, context);
		await editTo(page, TEXT.replace("five times", "with a delay"));
		await press(page, "Publish…");
		await page.screen.findByText("Resolved, words gone");
		assert.equal(page.screen.getByRole("checkbox", { name: "Remove" }).getAttribute("aria-checked"), "true");
		await press(page, "Publish");
		const removed = within(await page.screen.findByRole("region", { name: "Removed threads" }));
		removed.getByText("A delay is better.");
		removed.getByText("Added in version 1, removed in version 2");
		await page.user.click(removed.getByRole("button", { name: "1 comment" }));
		await says("About five times");
		assert.equal(within(openThread()).queryByRole("button", { name: "Reply to this thread" }), null);
		await page.user.click(removed.getByRole("button", { name: "Put back" }));
		await waitFor(() => assert.equal(page.screen.queryByRole("region", { name: "Removed threads" }), null));
		await press(page, "Reply to this thread");
	});

	it("say that a small fix changes a thread's words, and are marked in the list", async () => {
		const { page, document: id } = await opened();
		await started(page, id, "five times");
		await editTo(page, TEXT.replace("five times", "5 times"));
		await press(page, "Publish…");
		await page.user.click(await page.screen.findByRole("radio", { name: /Small fix/ }));
		await page.screen.findByText(/This changes words that threads are on: “five times”/);
		await press(page, "Publish");
		await press(page, "Version 2");
		await page.screen.findByText("Small fix");
	});

	it("stand beside a comment whose author read another one than the thread started in", async () => {
		const { page, document: id } = await opened();
		const said = (count: number) =>
			waitFor(() => assert.equal(openThread().querySelectorAll("[data-comment]").length, count));
		await started(page, id, "five times");
		await press(page, MARK);
		await press(page, "Reply to this thread");
		await say(page, "Reply to this thread", "On the first text.");
		await page.user.click(within(openThread()).getAllByRole("button", { name: "Reply" }).at(-1)!);
		await said(2);
		await (await held(page, id)).write.publish({ base: 1, markdown: `${TEXT}\n\nMore.` }, context);
		await press(page, "Open version 2");
		await press(page, "Reply to this thread");
		await say(page, "Reply to this thread", "On the second text.");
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
});

describe("a draft", () => {
	it("is there again after closing it, until the Editor discards it", async () => {
		const { page } = await opened();
		await editTo(page, `${TEXT}\n\nMine.`);
		await press(page, "Close");
		assert.equal(page.screen.queryByText("Mine."), null, "only the published text shows");
		await press(page, "Continue your draft");
		assert.equal((await field(page)).text(), `${TEXT}\n\nMine.`);
		await press(page, "Discard draft");
		await press(page, "Discard draft");
		await button(page, "Edit text");
	});

	it("takes in what someone else publishes, and keeps the caret at its words", async () => {
		const { page, document: id } = await opened();
		await editTo(page, TEXT.replace("five times", "six times"));
		const area = await field(page);
		await area.select("times");
		await page.user.keyboard("{ArrowLeft}");
		await (await held(page, id)).write.publish({ base: 1, markdown: `Intro.\n\n${TEXT}` }, context);
		await page.screen.findByText(/published version 2 meanwhile/);
		assert.equal(area.text(), `Intro.\n\n${TEXT.replace("five times", "six times")}`);
		assert.equal(area.text().slice(area.caret()).slice(0, 5), "times");
	});

	it("asks which words to keep when both changed a sentence", async () => {
		const { page, document: id } = await opened();
		await editTo(page, TEXT.replace("five times", "six times"));
		await (await held(page, id)).write.publish({ base: 1, markdown: TEXT.replace("five", "ten") }, context);
		await page.screen.findByText("Failed jobs are retried ten times.");
		await page.screen.findByText("Failed jobs are retried six times.");
		await press(page, "Keep yours");
		assert.equal((await field(page)).text(), TEXT.replace("five times", "six times"));
		await press(page, "Publish…");
		await button(page, "Publish");
	});
});

describe("pending fixes", () => {
	it("start on selected words, show old and new, and go out together", async () => {
		const { page } = await opened();
		await select(page, "must");
		await pick(page, "Fix");
		const words = await page.screen.findByLabelText<HTMLTextAreaElement>("New words");
		await waitFor(() => assert.equal(words.value, "must"));
		await replaceIn(words, "should");
		await press(page, "Add to pending fixes");
		await press(page, "Show fixes");
		const list = within(await page.screen.findByRole("region", { name: "1 pending fix" }));
		assert.deepEqual([list.getByText("must").tagName, list.getByText("should").tagName], ["DEL", "INS"]);
		await press(page, "Publish as version 2, a small fix");
		await waitFor(() => assert.equal(document.querySelector("article strong")?.textContent, "should"));
		assert.equal(page.screen.queryByText("1 pending fix"), null);
	});

	it("go along with a revision, unless its Editor leaves them", async () => {
		const { page, document: id } = await opened();
		const { write: writes } = await held(page, id);
		const start = TEXT.indexOf("person");
		await writes.addFix({ version: 1, start, end: start + 6, after: "human" }, context);
		await editTo(page, `${TEXT}\n\nMore.`);
		await press(page, "Publish…");
		await page.screen.findByRole("checkbox", { name: "Take along 1 pending fix" });
		await press(page, "Publish");
		await page.screen.findByText(/a human looks at them/);
		await page.screen.findByText("More.");
	});
});

describe("a Participant", () => {
	it("discusses, but gets no way to edit the text or make a canvas", async () => {
		const { page } = await opened({ as: "participant" });
		await select(page, "five times");
		await pick(page, "Comment");
		await say(page, "New thread", "Why five?");
		await page.loaded();
		assert.equal(page.screen.queryByRole("button", { name: "Edit text" }), null);
		assert.equal(page.screen.queryByRole("button", { name: "Add canvas" }), null);
		await press(page, "Start thread");
		await page.screen.findByText("Why five?");
	});
});
