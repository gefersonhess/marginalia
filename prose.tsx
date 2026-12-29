import { Diagram } from "@earendil-works/elanor-markdown/react";
import type { Element, ElementContent } from "hast";
import { createElement, memo, type ReactNode } from "react";
import { DocLink } from "./doc-link.tsx";
import { targetOf } from "./links.ts";
import styles from "./marginalia.module.css";
import { type Block, textOf } from "./text.ts";
import type { Range } from "./words.ts";

export type Look = "plain" | "open" | "resolved";
export type Mark = Range & { readonly id: string; readonly look: Look };

const LINKS = /^(https?:|mailto:|#)/i;
const IMAGES = /^https?:/i;
const TAGS = new Set(
	"a blockquote br code del em h1 h2 h3 h4 h5 h6 hr img input li ol p pre strong sup table tbody td th thead tr ul".split(
		" ",
	),
);

const ROWS = new Set(["table", "thead", "tbody", "tr"]);

type Props = { readonly block: Block; readonly marks?: readonly Mark[]; readonly onMark?: (id: string) => void };

/** One block of a document, with the words its threads are on marked. */
export const Prose = memo(function Prose({ block, marks = [], onMark }: Props) {
	const inside = marks.filter(({ start, end }) => end > block.start && start < block.start + block.text.length);
	if (block.kind === "diagram") {
		const look = inside.find((mark) => mark.look === "open")?.look ?? inside[0]?.look ?? "none";
		return (
			<div className={styles.diagram} data-look={look} data-marks={inside.map(({ id }) => id).join(" ")}>
				<Diagram source={block.text} />
			</div>
		);
	}
	return (
		<div className={styles.prose} data-start={block.start}>
			{drawn(block.element, block.start, "0", (text, from, key) => marked(text, from, key, inside, onMark))}
		</div>
	);
});

type DrawText = (text: string, from: number, key: string) => ReactNode;

function drawn(node: ElementContent, from: number, key: string, draw: DrawText): ReactNode {
	if (node.type === "text") return draw(node.value, from, key);
	if (node.type !== "element") return null;
	let at = from;
	const children = node.children.map((child, i) => {
		const start = at;
		at += textOf(child).length;
		// React refuses the line breaks between the rows and cells of a table.
		if (child.type === "text" && ROWS.has(node.tagName)) return null;
		return drawn(child, start, `${key}.${i}`, draw);
	});
	if (!TAGS.has(node.tagName)) return children;
	const to = node.tagName === "a" ? targetOf(String(node.properties.href)) : undefined;
	if (to !== undefined)
		return (
			<DocLink key={key} to={to}>
				{children}
			</DocLink>
		);
	return createElement(node.tagName, { key, ...propsOf(node) }, ...(children.length > 0 ? children : []));
}

function propsOf({ tagName, properties }: Element): Readonly<Record<string, unknown>> {
	const { href, src, alt, title, start, align, checked } = properties;
	if (tagName === "a") {
		const isSafe = typeof href === "string" && LINKS.test(href);
		return { title, ...(isSafe ? { href, target: "_blank", rel: "noopener noreferrer" } : {}) };
	}
	if (tagName === "img") return { alt: alt ?? "", title, ...(IMAGES.test(String(src)) ? { src } : {}) };
	if (tagName === "input") return { type: "checkbox", checked: checked === true, disabled: true, readOnly: true };
	if (tagName === "ol") return { start };
	if (tagName === "td" || tagName === "th") return { align };
	return {};
}

function marked(
	text: string,
	from: number,
	key: string,
	marks: readonly Mark[],
	onMark: ((id: string) => void) | undefined,
): ReactNode {
	const to = from + text.length;
	const cuts = new Set([from, to]);
	for (const at of marks.flatMap(({ start, end }) => [start, end])) if (at > from && at < to) cuts.add(at);
	if (cuts.size === 2 && !marks.some(({ start, end }) => start <= from && end >= to)) return text;
	const edges = [...cuts].sort((a, b) => a - b);
	return edges.slice(0, -1).map((start, i) => {
		const end = edges[i + 1]!;
		const piece = text.slice(start - from, end - from);
		const over = marks
			.filter((mark) => mark.start <= start && mark.end >= end)
			.sort((a, b) => a.end - a.start - (b.end - b.start));
		const [narrowest] = over;
		if (narrowest === undefined || piece.trim() === "") return piece;
		const open = () => {
			if (document.getSelection()?.isCollapsed !== false) onMark?.(narrowest.id);
		};
		return (
			// biome-ignore lint/a11y/useSemanticElements: a button can't break across lines of text
			<span
				className={styles.mark}
				data-look={over.find(({ look }) => look === "open")?.look ?? narrowest.look}
				data-marks={over.map(({ id }) => id).join(" ")}
				key={`${key}:${start}`}
				onClick={open}
				onKeyDown={(event) => event.key === "Enter" && open()}
				role="button"
				tabIndex={0}
			>
				{piece}
			</span>
		);
	});
}
