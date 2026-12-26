import type { Range as Words } from "./words.ts";

export type Selected = { readonly text: string; readonly rect: DOMRect } & (
	| { readonly kind: "words"; readonly range: Words }
	| { readonly kind: "comment"; readonly comment: string }
);

/** What the reader selected in `view`: words of the document, or of one comment. */
export function selectedIn(view: HTMLElement): Selected | undefined {
	const selection = document.getSelection();
	const text = selection?.toString().trim() ?? "";
	if (selection === null || text === "" || !view.contains(selection.anchorNode)) return undefined;
	const range = selection.getRangeAt(0);
	const rect = range.getBoundingClientRect();
	const from = range.startContainer;
	const comment = (from instanceof Element ? from : from.parentElement)?.closest<HTMLElement>("[data-comment]");
	if (comment) {
		const isInOne = comment.contains(range.endContainer);
		return isInOne ? { kind: "comment", comment: comment.dataset.comment!, text, rect } : undefined;
	}
	const blocks = [...view.querySelectorAll<HTMLElement>("article [data-start]")].filter((block) =>
		range.intersectsNode(block),
	);
	const [first] = blocks;
	const last = blocks.at(-1);
	if (first === undefined || last === undefined || !first.contains(from)) return undefined;
	const start = offsetIn(first, from, range.startOffset);
	const end = last.contains(range.endContainer)
		? offsetIn(last, range.endContainer, range.endOffset)
		: Number(last.dataset.start) + last.textContent.length;
	return { kind: "words", range: { start, end }, text, rect };
}

function offsetIn(block: HTMLElement, node: Node, offset: number): number {
	const range = document.createRange();
	range.selectNodeContents(block);
	range.setEnd(node, offset);
	return Number(block.dataset.start) + range.toString().length;
}
