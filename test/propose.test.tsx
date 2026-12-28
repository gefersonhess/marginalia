import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type ComponentPageOptions, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { useThing } from "@earendil-works/pi-roam/v1/web";
import { waitFor, within } from "@testing-library/dom";
import { type DocumentId, DocumentKind } from "../contract.ts";
import { documentText } from "../text.ts";
import { DOCUMENT_READ, DocumentScreen } from "../view.tsx";
import { inSession, propose } from "./propose-case.node.ts";

const NO_ROUTE = { value: undefined, inner: [], go: () => {}, replace: () => {} };
const TEXT = "# Queue\n\nFailed jobs are retried **five** times. Then a person looks at them.";
const BEFORE = "Failed jobs are retried **five** times.";
const AFTER = `${BEFORE} Emails are retried for two hours.`;

function Screen({ workspace, document }: { readonly workspace: WorkspaceId; readonly document: DocumentId }) {
	const hold = useThing(DocumentKind, workspace, document, DOCUMENT_READ);
	if (hold.kind !== "ready") return null;
	const part = { workspace, thing: document, held: hold.held, readOnly: false, kept: null, route: NO_ROUTE };
	return <DocumentScreen {...part} />;
}

/** A document in a session, with a thread on "five times" resolved into a summary. */
async function resolved(options: ComponentPageOptions = {}) {
	const page = await componentPage({ viewport: { width: 1300, height: 900, phone: false }, ...options });
	const { workspace, document } = await inSession(page.team, TEXT);
	const ref = await page.host.get(DocumentKind.contract, { workspace, thing: document }, context);
	await until(ref.state, () => ref.startThread !== undefined, context);
	const start = documentText(TEXT).text.indexOf("five times");
	const on = { version: 1, start, end: start + 10 };
	const { thread } = await ref.startThread!({ ...on, body: "Is that enough for emails?" }, context);
	await ref.resolve!({ level: thread, summary: "Emails need two hours." }, context);
	page.render(<Screen document={document} workspace={workspace} />);
	await page.user.click(await page.screen.findByRole("button", { name: /^Resolved, 1 comment/ }));
	await page.screen.findByText("Emails need two hours.");
	const press = async (name: string) => page.user.click(await page.screen.findByRole("button", { name }));
	const asked = async () => {
		await press("Propose a change");
		await page.screen.findByText("The agent is writing a change to the text…");
		const { rows } = await until(ref.answers!, ({ rows }) => rows.length === 1, context);
		await propose({ document, answer: rows[0]!.answer, before: BEFORE, after: AFTER });
		const words = await page.screen.findByLabelText<HTMLTextAreaElement>("New words");
		assert.equal(words.value, AFTER);
		return words;
	};
	return { page, ref, press, asked };
}

describe("a proposed change", () => {
	it("goes from a resolved thread, as its Editor changed it, onto the pending fixes and into a revision", async () => {
		const { page, press, asked } = await resolved();
		const words = await asked();
		words.focus();
		words.setSelectionRange(AFTER.length, AFTER.length);
		await page.user.keyboard(" Then it stops.");
		await press("Add to pending fixes");
		await press("Show fixes");
		const list = within(await page.screen.findByRole("region", { name: "1 pending fix" }));
		assert.equal(list.getByText(`${AFTER} Then it stops.`).tagName, "INS");
		assert.equal(page.screen.queryByRole("region", { name: "Proposed change to the text" }), null);
		await press("Publish in a revision…");
		await press("Publish…");
		await page.screen.findByRole("checkbox", { name: "Take along 1 pending fix" });
		await press("Publish");
		await waitFor(() =>
			assert.match(document.querySelector("article")!.textContent, /for two hours\. Then it stops\./),
		);
	});

	it("can be discarded, and asked for again", async () => {
		const { page, press, asked } = await resolved();
		await asked();
		await press("Discard");
		await page.screen.findByRole("button", { name: "Propose a change" });
		assert.equal(page.screen.queryByLabelText("New words"), null);
	});

	it("says so when the text changed under it", async () => {
		const { page, ref, asked } = await resolved();
		await asked();
		await ref.publish!({ base: 1, markdown: TEXT.replace("Failed", "Broken") }, context);
		await page.user.click(await page.screen.findByRole("button", { name: "Open version 2" }));
		await page.screen.findByText(/no longer fits/);
		assert.equal(page.screen.getByRole<HTMLButtonElement>("button", { name: "Add to pending fixes" }).disabled, true);
	});

	it("is an Editor's to ask for", async () => {
		const { page } = await resolved({ as: "participant" });
		await page.loaded();
		assert.ok(page.screen.getByRole("button", { name: "Edit summary" }));
		assert.equal(page.screen.queryByRole("button", { name: "Propose a change" }), null);
	});
});
