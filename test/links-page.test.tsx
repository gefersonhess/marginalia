import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until, withTicks } from "@earendil-works/pi-roam/v1";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor, within } from "@testing-library/dom";
import { DocumentKind, DocumentView } from "../contract.ts";
import { linkTo } from "../links.ts";
import { documentText } from "../text.ts";
import { markdownField } from "./markdown-field.ts";

const TEXT = "# Queue\n\nFailed jobs are retried five times.";

type Id = Awaited<ReturnType<typeof make>>;
const make = (page: ComponentPage, name: string, markdown: string) =>
	page.make(DocumentKind, { name, input: { markdown } });

const paged = (options: ComponentPageOptions = {}) =>
	componentPage({ viewport: { width: 1300, height: 900, phone: false }, ...options });

async function open(page: ComponentPage, document: Id, words: RegExp) {
	page.show(document, DocumentView);
	await page.screen.findByText(words);
	await page.loaded();
}

async function held(page: ComponentPage, document: ThingId) {
	const ref = await page.host.get(DocumentKind.contract, { workspace: page.team, thing: document }, context);
	const [read, comment] = [withTicks(ref, "read"), withTicks(ref, "comment")];
	assert.ok(read !== undefined && comment !== undefined);
	return { ref, read, comment };
}

async function started(page: ComponentPage, document: ThingId, quote: string, body: string) {
	const { read, comment } = await held(page, document);
	const { version, markdown } = await read.source({}, context);
	const start = documentText(markdown).text.indexOf(quote);
	return comment.startThread({ version, start, end: start + quote.length, body }, context);
}

const press = async (page: ComponentPage, name: string | RegExp) =>
	page.user.click(await page.screen.findByRole("button", { name }));
const linkedFrom = (page: ComponentPage) => page.screen.findByRole("region", { name: "Linked from" });
const movedTo = (page: ComponentPage, document: ThingId) =>
	waitFor(() => assert.ok(page.moves.at(-1)?.to.includes(document), JSON.stringify(page.moves)));

describe("a link", () => {
	it("leads to a document from the text and from a comment, under its current name", async () => {
		const page = await paged();
		const queue = await make(page, "Queue", TEXT);
		const link = linkTo("the queue", { document: queue, thread: null });
		const alerts = await make(page, "Alerts", `Built on ${link}.`);
		await started(page, alerts, "Built", `See ${link}.`);
		await open(page, alerts, /Built/);
		await press(page, /On “Built”/);
		const links = await page.screen.findAllByRole("link", { name: "the queue" });
		assert.equal(links.length, 2);
		for (const each of links) {
			assert.equal(each.title, "Queue");
			assert.ok(each.getAttribute("href")?.includes(queue));
		}
	});

	it("is only words when its document can't be opened", async () => {
		const page = await paged();
		const gone = linkTo("Old plan", { document: "0190aa11-22bb-7ccc-8ddd-0123456789ab", thread: null });
		await open(page, await make(page, "Alerts", `After ${gone}.`), /After/);
		assert.equal((await page.screen.findByTitle("You can't open this document.")).textContent, "Old plan");
		assert.equal(page.screen.queryByRole("link", { name: "Old plan" }), null);
	});

	it("to a thread opens it, in this document and in another", async () => {
		const page = await paged();
		const queue = await make(page, "Queue", TEXT);
		const { thread } = await started(page, queue, "five times", "Why five?");
		const link = linkTo("why five", { document: queue, thread });
		const alerts = await make(page, "Alerts", `Read ${link}.`);
		await started(page, queue, "Failed jobs", `Like ${link}`);

		await open(page, queue, /retried/);
		await press(page, /On “Failed jobs”/);
		const inThread = within(await page.screen.findByRole("region", { name: "“Failed jobs”" }));
		await page.user.click(await inThread.findByRole("link", { name: "why five" }));
		const card = () => page.screen.findByRole("region", { name: "“five times”" });
		assert.ok(within(await card()).getByText("Why five?"));

		await open(page, alerts, /Read/);
		await page.user.click(await page.screen.findByRole("link", { name: "why five" }));
		await card();
		await movedTo(page, queue);
	});

	it("to a thread opens it in the list of threads on a phone too", async () => {
		const page = await paged({ viewport: { width: 390, height: 844, phone: true } });
		const queue = await make(page, "Queue", TEXT);
		const { thread } = await started(page, queue, "five times", "Why five?");
		await started(page, queue, "Failed jobs", `Like ${linkTo("why five", { document: queue, thread })}`);
		await open(page, queue, /retried/);
		await press(page, /^Discuss/);
		await press(page, /Like why five/);
		await page.user.click(await page.screen.findByRole("link", { name: "why five" }));
		const card = await page.screen.findByRole("region", { name: "“five times”" });
		assert.ok(within(card).getByText("Why five?"));
	});
});

describe("Linked from", () => {
	it("shows what links here with the words around it, and leads to the thread", async () => {
		const page = await paged();
		const queue = await make(page, "Queue", TEXT);
		const link = linkTo("the queue", { document: queue, thread: null });
		const alerts = await make(page, "Alerts", `Built on ${link}, mostly.`);
		await started(page, alerts, "mostly", `Only ${link}?`);
		await open(page, queue, /retried/);
		const list = await linkedFrom(page);
		await waitFor(() =>
			assert.match(list.textContent, /Alerts.*Built on the queue, mostly\..*Only the queue\?.*in a comment/),
		);
		const links = await waitFor(() => {
			const shown = within(list).getAllByRole("link", { name: "the queue" });
			assert.equal(shown.length, 2);
			return shown;
		});
		await page.user.click(links[1]!);
		await page.screen.findByRole("region", { name: "“mostly”" });
		await movedTo(page, alerts);
	});
});

describe("typing [[", () => {
	it("finds a document by its name in the text, and Enter links it", async () => {
		const page = await paged();
		const queue = await make(page, "Job queue", TEXT);
		await make(page, "Billing", "Money.");
		await open(page, await make(page, "Alerts", "Built on"), /Built/);
		await press(page, "Edit text");
		const area = await markdownField(page, "Document in Markdown");
		await page.user.click(area.host);
		await page.user.keyboard("{End}");
		await page.user.keyboard(" [[[[");
		await waitFor(() => assert.equal(page.screen.queryAllByRole("option").length, 2));
		await page.user.keyboard("queue");
		await waitFor(() => assert.equal(page.screen.queryAllByRole("option").length, 1));
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.equal(area.text(), `Built on [Job queue](marginalia:${queue})`));
		assert.equal(area.caret(), area.text().length);
		await waitFor(() => assert.equal(page.screen.queryByRole("option"), null));
	});

	it("is what Link document does in a comment", async () => {
		const page = await paged();
		const queue = await make(page, "Job queue", TEXT);
		const alerts = await make(page, "Alerts", "Built on it.");
		await open(page, alerts, /Built/);
		await press(page, "Comment on this paragraph");
		await press(page, "Link document");
		await page.user.click(await page.screen.findByRole("option", { name: /Job queue/ }));
		await press(page, "Start thread");
		await page.screen.findByRole("link", { name: "Job queue" });
		const { read } = await held(page, queue);
		await waitFor(async () => assert.equal((await read.linkedFrom({}, context)).length, 1));
	});
});

describe("a new document from a thread", () => {
	it("links back to the thread, and the thread links to it", async () => {
		const page = await paged();
		const queue = await make(page, "Queue", TEXT);
		const { thread } = await started(page, queue, "five times", "Why five?");
		await open(page, queue, /retried/);
		await press(page, /On “five times”/);
		await press(page, "Reply to this thread");
		await press(page, "New document");
		await page.user.type(await page.screen.findByLabelText("Name of the new document"), "Retry policy");
		await page.user.click(page.screen.getAllByRole("button", { name: "Reply" }).at(-1)!);
		const link = await page.screen.findByRole("link", { name: "Retry policy" });
		const { ref, read } = await held(page, queue);
		const { rows } = await until(ref.comments!, ({ rows }) => rows.length === 2, context);
		const made = rows[1]!.body.match(/marginalia:([\w-]+)/)![1] as ThingId;
		assert.ok(link.getAttribute("href")?.includes(made));
		const { markdown } = await (await held(page, made)).read.source({}, context);
		assert.equal(markdown, `Started from [“five times” in Queue](marginalia:${queue}/${thread}).`);
		assert.deepEqual(
			(await read.linkedFrom({}, context)).map(({ name }) => name),
			["Retry policy"],
		);
	});

	it("isn't offered to someone who may not make one", async () => {
		const page = await paged({ as: "participant" });
		await open(page, await make(page, "Queue", "Failed jobs are retried."), /retried/);
		await press(page, "Comment on this paragraph");
		await page.loaded();
		assert.equal(page.screen.queryByRole("button", { name: "New document" }), null);
		await page.screen.findByRole("button", { name: "Link document" });
	});
});
