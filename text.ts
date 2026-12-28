import type { Element, ElementContent, Nodes, Text } from "hast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { toHast } from "mdast-util-to-hast";
import { gfm } from "micromark-extension-gfm";
import type { Range } from "./words.ts";

/** One paragraph, heading, list, table or diagram. `start` is its place in the whole text. */
export type Block = { readonly start: number; readonly text: string } & (
	| { readonly kind: "prose"; readonly element: Element }
	| { readonly kind: "diagram" }
);

export type DocumentText = { readonly text: string; readonly blocks: readonly Block[] };

/**
 * A document as its readers see it. The server and the page both call this, so an offset the page measures in a block
 * names the same words on the server.
 */
export function documentText(markdown: string): DocumentText {
	const tree = toHast(fromMarkdown(markdown, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] }), {
		handlers: { html: (_state, node: { readonly value: string }): Text => ({ type: "text", value: node.value }) },
	});
	const blocks: Block[] = [];
	let start = 0;
	for (const node of tree.type === "root" ? tree.children : []) {
		const element = elementOf(node);
		if (element === undefined) continue;
		const diagram = diagramOf(element);
		const text = diagram ?? textOf(element);
		blocks.push(diagram === undefined ? { kind: "prose", start, text, element } : { kind: "diagram", start, text });
		start += text.length + 1;
	}
	return { text: blocks.map((block) => block.text).join("\n"), blocks };
}

export function titleOf({ blocks }: DocumentText): string | undefined {
	const heading = blocks.find((block) => block.kind === "prose" && /^h[1-6]$/.test(block.element.tagName));
	return heading?.text.trim() || undefined;
}

export function blockAt({ blocks }: DocumentText, at: number): Block | undefined {
	return blocks.findLast((block) => block.start <= at);
}

/** These hold their words between marks, so half of one can't be changed by itself. */
const MARKED = new Set(["a", "code", "del", "em", "strong"]);

/** Where the words at `range` are written in `markdown`, with the marks and escapes they can't be changed without. */
export function sourceRange(markdown: string, { blocks }: DocumentText, range: Range): Range | undefined {
	let found: Range | undefined;
	const add = (start: number, end: number) => {
		found = { start: Math.min(found?.start ?? start, start), end: Math.max(found?.end ?? end, end) };
	};
	const visit = (node: ElementContent, from: number, around: Range | undefined) => {
		const to = from + textOf(node).length;
		if (to <= range.start || from >= range.end) return;
		const [start, end] = [node.position?.start.offset, node.position?.end.offset];
		const written = start === undefined || end === undefined ? around : { start, end };
		if (node.type !== "element") {
			if (written === undefined) return;
			const isAsRead = markdown.slice(written.start, written.end) === textOf(node);
			if (isAsRead) add(written.start + Math.max(0, range.start - from), written.end - Math.max(0, to - range.end));
			else add(written.start, written.end);
			return;
		}
		if (written !== undefined && MARKED.has(node.tagName) && (range.start < from || range.end > to))
			add(written.start, written.end);
		let at = from;
		for (const child of node.children) {
			visit(child, at, written);
			at += textOf(child).length;
		}
	};
	for (const block of blocks) if (block.kind === "prose") visit(block.element, block.start, undefined);
	return found;
}

/** Where `words` are in `text`, or undefined when they aren't there exactly once. */
export function onlyPlace(text: string, words: string): Range | undefined {
	const start = text.indexOf(words);
	return start < 0 || text.includes(words, start + 1) ? undefined : { start, end: start + words.length };
}

export const oneLine = (text: string): string => text.trim().replace(/\s+/g, " ");

/** `range` without the spaces around its words, or undefined when it has none. */
export function trimmed(text: string, { start, end }: Range): Range | undefined {
	const words = text.slice(start, end);
	const from = words.search(/\S/);
	return from < 0 ? undefined : { start: start + from, end: start + words.trimEnd().length };
}

function elementOf(node: Nodes): Element | undefined {
	if (node.type === "element") return node;
	if (node.type !== "text" || node.value.trim() === "") return undefined;
	return { type: "element", tagName: "p", properties: {}, children: [node] };
}

function diagramOf({ tagName, children: [code] }: Element): string | undefined {
	if (tagName !== "pre" || code?.type !== "element") return undefined;
	const { className } = code.properties;
	const isMermaid = Array.isArray(className) && className.includes("language-mermaid");
	return isMermaid ? textOf(code).trim() || undefined : undefined;
}

export function textOf(node: Nodes): string {
	if (node.type === "text") return node.value;
	return "children" in node ? node.children.map(textOf).join("") : "";
}

/** An id's part that differs between any two ids. An id that came from a file ends in it too. */
export const shortId = (id: string): string => id.slice(id.lastIndexOf("-") + 1);

const SLUG_MAX = 40;

/** `text` as a part of a file's path. */
export function slugOf(text: string, otherwise: string): string {
	const words = text.toLowerCase().match(/[\p{L}\p{N}\p{M}]+/gu) ?? [otherwise];
	let slug = words[0]!.slice(0, SLUG_MAX);
	for (const word of words.slice(1)) {
		if (slug.length + word.length >= SLUG_MAX) break;
		slug += `-${word}`;
	}
	return slug;
}
