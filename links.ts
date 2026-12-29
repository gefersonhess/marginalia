import type { ElementContent } from "hast";
import { documentText, oneLine, textOf } from "./text.ts";

/** What a link leads to: a document, or one thread of it. */
export type Target = { readonly document: string; readonly thread: string | null };

/** A link as it stands in a text, with what its paragraph says around it. */
export type Link = Target & { readonly before: string; readonly words: string; readonly after: string };

const SCHEME = "marginalia:";
const ADDRESS = new RegExp(`^${SCHEME}([\\w-]+)(?:/([\\w-]+))?$`);
const AROUND = 120;

export function targetOf(address: string): Target | undefined {
	const [, document, thread = null] = address.match(ADDRESS) ?? [];
	return document === undefined ? undefined : { document, thread };
}

export function linkTo(words: string, { document, thread }: Target): string {
	const label = oneLine(words).replace(/[\\`*_~[\]<>&!|]/g, "\\$&");
	return `[${label}](${SCHEME}${document}${thread === null ? "" : `/${thread}`})`;
}

export function linksIn(markdown: string): readonly Link[] {
	if (!markdown.includes(SCHEME)) return [];
	const links: Link[] = [];
	for (const block of documentText(markdown).blocks) {
		if (block.kind === "diagram") continue;
		const visit = (node: ElementContent, from: number) => {
			if (node.type !== "element") return;
			const target = node.tagName === "a" ? targetOf(String(node.properties.href)) : undefined;
			if (target !== undefined) {
				const to = from + textOf(node).length;
				const words = oneLine(block.text.slice(from, to));
				links.push({
					...target,
					before: ending(block.text.slice(0, from)),
					words,
					after: start(block.text.slice(to)),
				});
			}
			let at = from;
			for (const child of node.children) {
				visit(child, at);
				at += textOf(child).length;
			}
		};
		visit(block.element, 0);
	}
	return links;
}

const spaced = (text: string) => text.replace(/\s+/g, " ");

function ending(text: string): string {
	const line = spaced(text).trimStart();
	return line.length <= AROUND ? line : `…${line.slice(-AROUND).replace(/^\S*\s/, "")}`;
}

function start(text: string): string {
	const line = spaced(text).trimEnd();
	return line.length <= AROUND ? line : `${line.slice(0, AROUND).replace(/\s\S*$/, "")}…`;
}
