import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
	type ComponentPage,
	type ComponentPageOptions,
	componentPage,
} from "@earendil-works/pi-roam/v1/testing/component";
import { isTextField } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor, within } from "@testing-library/dom";
import { DocumentKind, DocumentView } from "../contract.ts";
import { type MarkdownField, markdownField } from "./markdown-field.ts";

const WIDE: ComponentPageOptions = { viewport: { width: 1300, height: 900, phone: false } };
const PHONE: ComponentPageOptions = { viewport: { width: 390, height: 844, phone: true } };

async function opened(options = WIDE, markdown = "Jobs retry."): Promise<ComponentPage> {
	const page = await componentPage(options);
	const document = await page.make(DocumentKind, { name: "Queue", input: { markdown } });
	page.show(document, DocumentView);
	await page.screen.findByText("Jobs retry.");
	await page.loaded();
	return page;
}

const press = async (page: ComponentPage, name: string) =>
	page.user.click(await page.screen.findByRole("button", { name }));
const says = (field: MarkdownField, text: string) => waitFor(() => assert.equal(field.text(), text));
async function pick(page: ComponentPage, toolbar: string, name: string) {
	const bar = await page.screen.findByRole("toolbar", { name: toolbar });
	await page.user.click(within(bar).getByRole("button", { name }));
}

async function inDraft(page: ComponentPage) {
	await press(page, "Edit text");
	return markdownField(page, "Document in Markdown");
}

async function inComment(page: ComponentPage) {
	await press(page, "Comment on this paragraph");
	return markdownField(page, "New thread");
}

const TABLE = "| Job | Runs |\n| --- | ---- |\n| a | 1 |";

for (const [place, open] of [
	["a draft", inDraft],
	["a comment", inComment],
] as const) {
	describe(`typing Markdown in ${place}`, () => {
		it("goes on with a list, and leaves it from an empty item", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write("- one");
			for (const keys of ["{Enter}", "two", "{Enter}", "{Tab}", "three", "{Enter}", "{Enter}", "{Enter}", "End"])
				await page.user.keyboard(keys);
			await says(field, "- one\n- two\n  - three\n\nEnd");
		});

		it("makes words bold with a shortcut, and undo takes it back", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write("Jobs retry");
			await field.select("retry");
			await page.user.keyboard("{Control>}b{/Control}");
			await says(field, "Jobs **retry**");
			await page.user.keyboard("{Control>}z{/Control}");
			await says(field, "Jobs retry");
		});

		it("makes a link of words when a web address is pasted over them", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write("Jobs retry");
			await field.select("retry");
			field.paste("https://example.com");
			await says(field, "Jobs [retry](https://example.com)");
		});

		it("inserts what is picked after a slash", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write("/");
			await waitFor(() => assert.equal(page.screen.queryAllByRole("option").length, 11));
			await page.user.keyboard("table");
			await waitFor(() => assert.equal(page.screen.queryAllByRole("option").length, 1));
			await page.user.keyboard("{Enter}");
			await waitFor(() => assert.match(field.text(), /^\| Column 1 \| Column 2 \|\n\| -+ \| -+ \|\n\| +\| +\|$/));
			await page.user.keyboard("Job");
			await waitFor(() => assert.match(field.text(), /^\| Job \| Column 2 \|/));
		});

		it("goes from cell to cell with Tab, and changes the table from its toolbar", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write(TABLE);
			await field.select("1");
			await page.user.keyboard("{Tab}");
			await page.user.keyboard("b");
			await page.user.keyboard("{Tab}");
			await page.user.keyboard("20");
			await pick(page, "Table", "Align right");
			await pick(page, "Table", "Move row up");
			await says(field, "| Job | Runs |\n| --- | ---: |\n| b   |   20 |\n| a   |    1 |");
			await pick(page, "Table", "Delete row");
			await says(field, "| Job | Runs |\n| --- | ---: |\n| a   |    1 |");
			assert.ok(field.isFocused(), "typing goes on in the field");
		});

		it("formats selected words from a toolbar", async () => {
			const page = await opened();
			const field = await open(page);
			await field.write("Jobs retry");
			await field.select("retry");
			await pick(page, "Format", "Bold");
			await says(field, "Jobs **retry**");
			await pick(page, "Format", "Quote");
			await says(field, "> Jobs **retry**");
		});
	});
}

describe("a Markdown field", () => {
	it("keeps its keys from the page, and Escape only closes a menu", async () => {
		const page = await opened();
		const field = await inComment(page);
		await page.user.click(field.host);
		await page.user.keyboard("/");
		await page.screen.findByRole("listbox", { name: "Insert" });
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(page.screen.queryByRole("listbox"), null));
		assert.equal(field.text(), "/");
		assert.ok(field.isFocused());
	});

	it("keeps its keys from a plugin that takes them outside text fields", async () => {
		const page = await opened();
		const field = await inComment(page);
		const take = (event: KeyboardEvent) => {
			if (!isTextField(document.activeElement)) event.preventDefault();
		};
		addEventListener("keydown", take, true);
		try {
			await page.user.keyboard("just make 5 jobs");
			await says(field, "just make 5 jobs");
		} finally {
			removeEventListener("keydown", take, true);
		}
	});

	it("sends a comment with Ctrl and Enter", async () => {
		const page = await opened();
		const field = await inComment(page);
		await field.write("Why?");
		await page.user.keyboard("{Control>}{Enter}{/Control}");
		await page.screen.findByText("Why?");
	});

	it("shows a comment as it will read, and keeps what was written", async () => {
		const page = await opened();
		const field = await inComment(page);
		await field.write("Runs **twice**");
		const views = within(field.host.closest("section")!).getByRole("group", { name: "Write or read" });
		await page.user.click(within(views).getByRole("button", { name: "Read" }));
		const preview = await page.screen.findByRole("region", { name: "Preview" });
		assert.equal(within(preview).getByText("twice").tagName, "STRONG");
		await page.user.click(within(views).getByRole("button", { name: "Write" }));
		assert.equal(field.text(), "Runs **twice**");
	});

	it("shows the text beside the preview on a wide page", async () => {
		const wide = await opened();
		await inDraft(wide);
		assert.ok(wide.screen.queryByRole("article", { name: "Preview" }));
	});

	it("shows the text alone on a phone, and fits there with its toolbar", async () => {
		const page = await opened(PHONE);
		const field = await inDraft(page);
		assert.equal(page.screen.queryByRole("article", { name: "Preview" }), null);
		const words = "Jobs that fail are tried again, and then a person looks at the last ones";
		await field.write(`${words}\n\n| ${"wide ".repeat(20)}| b |\n| --- | --- |\n| cell | d |`);
		const { height } = field.host.shadowRoot!.querySelector(".cm-line")!.getBoundingClientRect();
		assert.ok(height > 40, "words wrap beside a wide table");
		for (const [selected, name] of [
			["last ones", "Format"],
			["cell", "Table"],
		] as const) {
			await field.select(selected);
			const bar = await page.screen.findByRole("toolbar", { name });
			const { left, right } = bar.getBoundingClientRect();
			assert.ok(left >= 0 && right <= innerWidth, `the toolbar is from ${left} to ${right}`);
		}
		assert.ok(document.documentElement.scrollWidth <= innerWidth, "the page doesn't scroll sideways");
	});
});

describe("a table in a document", () => {
	it("keeps its words whole on a phone, and its columns aligned", async () => {
		const cells = ["Configuration", "Responsibility", "Infrastructure", "Troubleshooting"];
		const rows = [`| ${cells.join(" | ")} |`, "| --- | ---: | :---: | --- |", `| ${cells.join(" | ")} |`];
		const page = await opened(PHONE, `Jobs retry.\n\n${rows.join("\n")}`);
		const row = page.screen.getAllByRole("cell");
		for (const cell of row) {
			const range = document.createRange();
			range.selectNodeContents(cell);
			assert.equal(range.getClientRects().length, 1, `"${cell.textContent}" is on one line`);
		}
		assert.deepEqual(
			row.map((cell) => getComputedStyle(cell).textAlign.replace("-webkit-", "")),
			["start", "right", "center", "start"],
		);
		assert.ok(document.documentElement.scrollWidth <= innerWidth, "the page doesn't scroll sideways");
	});
});
