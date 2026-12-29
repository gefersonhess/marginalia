import assert from "node:assert/strict";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";

/** A field for Markdown as its page's person has it: what it says, what is selected, and typing into it. */
export type MarkdownField = {
	readonly host: HTMLElement;
	readonly text: () => string;
	readonly caret: () => number;
	readonly isFocused: () => boolean;
	readonly select: (words: string) => Promise<void>;
	readonly write: (text: string) => Promise<void>;
	readonly paste: (text: string) => void;
};

const contentOf = (host: Element) => host.shadowRoot?.querySelector<HTMLElement>(".cm-content") ?? undefined;

/** Finds the field in its shadow root, where Testing Library doesn't look. */
export function markdownField(page: ComponentPage, label: string | RegExp): Promise<MarkdownField> {
	const isNamed = (name: string) => (typeof label === "string" ? name === label : label.test(name));
	return waitFor(() => {
		const host = [...document.querySelectorAll<HTMLElement>("[data-markdown-field]")].find((each) =>
			isNamed(contentOf(each)?.getAttribute("aria-label") ?? ""),
		);
		assert.ok(host !== undefined, `no Markdown field is named ${label}`);
		return fieldIn(page, host, contentOf(host)!);
	});
}

function fieldIn(page: ComponentPage, host: HTMLElement, content: HTMLElement): MarkdownField {
	const root = host.shadowRoot as ShadowRoot & { getSelection(): Selection };
	const lines = () => [...content.querySelectorAll(".cm-line")];
	const text = () =>
		lines()
			.map((line) => line.textContent)
			.join("\n");
	const pointAt = (offset: number): [Node, number] => {
		let left = offset;
		for (const line of lines()) {
			if (left <= line.textContent.length) {
				const walker = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
				for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
					if (left <= node.textContent!.length) return [node, left];
					left -= node.textContent!.length;
				}
				return [line, 0];
			}
			left -= line.textContent.length + 1;
		}
		throw new Error(`the field has no place ${offset}`);
	};
	const selectRange = async (from: number, to: number) => {
		content.focus();
		root.getSelection().setBaseAndExtent(...pointAt(from), ...pointAt(to));
		// The field hears of a selection it didn't make a moment later.
		await new Promise((resolve) => setTimeout(resolve, 50));
	};
	return {
		host,
		text,
		caret: () => {
			const { focusNode, focusOffset } = root.getSelection();
			const range = document.createRange();
			const line = lines().findIndex((each) => each.contains(focusNode));
			range.setStart(lines()[line]!, 0);
			range.setEnd(focusNode!, focusOffset);
			const before = lines().slice(0, line);
			return before.reduce((sum, each) => sum + each.textContent.length + 1, range.toString().length);
		},
		isFocused: () => document.activeElement === host && root.activeElement === content,
		select: (words) => {
			const start = text().indexOf(words);
			assert.ok(start >= 0, `"${words}" is not in the field`);
			return selectRange(start, start + words.length);
		},
		write: async (markdown) => {
			await selectRange(0, text().length);
			await page.user.keyboard("{Backspace}");
			content.focus();
			document.execCommand("insertText", false, markdown);
			await waitFor(() => assert.equal(text(), markdown));
		},
		paste: (clipboard) => {
			const clipboardData = new DataTransfer();
			clipboardData.setData("text/plain", clipboard);
			content.dispatchEvent(new ClipboardEvent("paste", { clipboardData, bubbles: true, cancelable: true }));
		},
	};
}
