import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { DocumentKind, DocumentView } from "../contract.ts";

async function opened(): Promise<ComponentPage> {
	const page = await componentPage({ viewport: { width: 1300, height: 900, phone: false } });
	const document = await page.make(DocumentKind, { name: "Queue", input: { markdown: "Jobs retry." } });
	page.show(document, DocumentView);
	await page.screen.findByText("Jobs retry.");
	await page.loaded();
	return page;
}

const press = async (page: ComponentPage, name: string) =>
	page.user.click(await page.screen.findByRole("button", { name }));

async function inDraft(page: ComponentPage) {
	await press(page, "Edit text");
	return page.screen.findByLabelText<HTMLTextAreaElement>("Document in Markdown");
}

async function inComment(page: ComponentPage) {
	await press(page, "Comment on this paragraph");
	return page.screen.findByLabelText<HTMLTextAreaElement>("New thread");
}

const select = (area: HTMLTextAreaElement, words: string) => {
	const start = area.value.indexOf(words);
	area.focus();
	area.setSelectionRange(start, start + words.length);
};

for (const [place, open] of [
	["a draft", inDraft],
	["a comment", inComment],
] as const) {
	describe(`typing Markdown in ${place}`, () => {
		it("goes on with a list, and leaves it from an empty item", async () => {
			const page = await opened();
			const area = await open(page);
			await page.user.clear(area);
			await page.user.type(area, "- one");
			for (const keys of ["{Enter}", "two", "{Enter}", "{Tab}", "three", "{Enter}", "{Enter}", "{Enter}", "End"])
				await page.user.keyboard(keys);
			await waitFor(() => assert.equal(area.value, "- one\n- two\n  - three\n\nEnd"));
		});

		it("makes words bold with a shortcut, and the browser's undo takes it back", async () => {
			const page = await opened();
			const area = await open(page);
			await page.user.clear(area);
			await page.user.type(area, "Jobs retry");
			select(area, "retry");
			await page.user.keyboard("{Control>}b{/Control}");
			await waitFor(() => assert.equal(area.value, "Jobs **retry**"));
			document.execCommand("undo");
			await waitFor(() => assert.equal(area.value, "Jobs retry"));
		});

		it("makes a link of words when a web address is pasted over them", async () => {
			const page = await opened();
			const area = await open(page);
			await page.user.clear(area);
			await page.user.type(area, "Jobs retry");
			select(area, "retry");
			const clipboardData = new DataTransfer();
			clipboardData.setData("text/plain", "https://example.com");
			area.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
			await waitFor(() => assert.equal(area.value, "Jobs [retry](https://example.com)"));
		});
	});
}
