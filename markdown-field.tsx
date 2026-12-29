import { Annotation, EditorState, Prec, Transaction } from "@codemirror/state";
import { EditorView, keymap } from "@codemirror/view";
import { type Ref, type RefObject, useImperativeHandle, useLayoutEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Documents } from "./documents.tsx";
import { Insertions } from "./insertions.tsx";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import type { TableHere } from "./tables.ts";
import { TableBar, WordsBar } from "./toolbars.tsx";
import { type Edit, isInCode } from "./typing.ts";
import { apply, selectedIn, tableIn, WRITING } from "./writing.ts";

/** What is typed after `[[`, up to the caret. */
const LINKED = /\[\[([^[\]\n]*)$/;
/** What is typed after `/` on a line of its own. */
const INSERTED = /^\/([\p{L}\p{N} ]*)$/u;
/** The room that a toolbar needs above the text it is for, below what stays at the top of the page. */
const BAR_ROOM = 120;
const MENU_ROOM = 320;

/** What helps where the caret is. `at` is the place in the text that it shows at. */
type Help = { readonly at: number } & (
	| { readonly kind: "documents"; readonly from: number; readonly words: string }
	| { readonly kind: "insertions"; readonly from: number; readonly words: string }
	| { readonly kind: "table"; readonly here: TableHere }
	| { readonly kind: "words" }
);
type Shown = { readonly help: Help; readonly left: number; readonly top: number; readonly isAbove: boolean };

/** Marks a change that came from the page, not from the person typing. */
const FromPage = Annotation.define<boolean>();

export type Field = Pick<HTMLElement, "focus" | "scrollIntoView">;

type Props = {
	readonly label: string;
	readonly value: string;
	readonly onChange: (value: string) => void;
	/** What Ctrl or Cmd with Enter does. */
	readonly onSend?: () => void;
	/** What Ctrl or Cmd with F does. The browser's own search misses the lines that aren't in sight. */
	readonly onFind?: (view: EditorView) => void;
	readonly autoFocus?: boolean;
	readonly ref?: Ref<Field>;
	readonly view?: RefObject<EditorView | null>;
};

/** A field for Markdown, which stays in sight and takes shape as it is typed. */
export function MarkdownField({ label, value, onChange, onSend, onFind, autoFocus = false, ref, view: outer }: Props) {
	const { t } = usePage();
	const box = useRef<HTMLDivElement>(null);
	const host = useRef<HTMLDivElement>(null);
	const [view, setView] = useState<EditorView | null>(null);
	const [shown, setShown] = useState<Shown | undefined>(undefined);
	const latest = useRef({ value, onChange, onSend, onFind });
	useImperativeHandle<Field | null, Field | null>(
		ref,
		() =>
			view && {
				focus: (options) => view.contentDOM.focus(options),
				scrollIntoView: (options) => host.current?.scrollIntoView(options),
			},
		[view],
	);
	useImperativeHandle<EditorView | null, EditorView | null>(outer, () => view, [view]);
	useLayoutEffect(() => {
		latest.current = { value, onChange, onSend, onFind };
	});
	useLayoutEffect(() => {
		const made = new EditorView({
			root: shadowOf(host.current!),
			parent: shadowOf(host.current!),
			state: EditorState.create({
				doc: latest.current.value,
				extensions: [
					EditorState.lineSeparator.of("\n"),
					EditorView.contentAttributes.of({ "aria-label": label }),
					Prec.highest(
						keymap.of(
							["Ctrl-Enter", "Meta-Enter"].map((key) => ({
								key,
								run: () => {
									latest.current.onSend?.();
									return latest.current.onSend !== undefined;
								},
							})),
						),
					),
					keymap.of([
						{
							key: "Mod-f",
							run: (view) => {
								latest.current.onFind?.(view);
								return latest.current.onFind !== undefined;
							},
						},
					]),
					WRITING,
					EditorView.updateListener.of((update) => {
						// At once, as in a field of the browser's: Ctrl+Enter right after a letter must send that letter too.
						if (update.docChanged && !update.transactions.some((each) => each.annotation(FromPage)))
							flushSync(() => latest.current.onChange(update.state.doc.toString()));
						if (update.docChanged || update.selectionSet || update.focusChanged || update.geometryChanged)
							update.view.requestMeasure({
								key: box,
								read: (view) => shownIn(view, box.current!),
								write: (next) => setShown(next),
							});
					}),
				],
			}),
		});
		setView(made);
		if (autoFocus) made.focus();
		return () => made.destroy();
	}, [label, autoFocus]);
	useLayoutEffect(() => {
		if (view === null) return;
		const before = view.state.doc.toString();
		if (before === value) return;
		view.dispatch({
			changes: difference(before, value),
			annotations: [FromPage.of(true), Transaction.addToHistory.of(false)],
		});
	}, [view, value]);
	const close = () => setShown(undefined);
	const write = (edit: Edit) => {
		close();
		apply(view!, edit);
	};
	const link = (from: number) => (text: string) => {
		const { text: all, start } = selectedIn(view!.state);
		const caret = from + text.length;
		write({ start: from, end: all.startsWith("]]", start) ? start + 2 : start, text, select: [caret, caret] });
	};
	const begin = () => {
		const { start, end } = selectedIn(view!.state);
		view!.focus();
		write({ start, end, text: "[[", select: [start + 2, start + 2] });
	};
	const { help } = shown ?? {};
	return (
		<div className={styles.markdownField} ref={box}>
			{/* biome-ignore lint/a11y/noStaticElementInteractions: the field inside takes the keys */}
			<div
				className={styles.fieldHost}
				data-markdown-field=""
				onKeyDown={(event) => {
					// The page takes a plain key for one of its own shortcuts: it can't see that this is a field.
					if (!event.metaKey && !event.ctrlKey && !event.altKey && event.key !== "Escape") event.stopPropagation();
				}}
				ref={host}
				role="presentation"
			/>
			{view !== null && shown !== undefined && help !== undefined && (
				// biome-ignore lint/a11y/noStaticElementInteractions: a press here must leave the focus in the field
				<div
					className={styles.floating}
					data-above={shown.isAbove || undefined}
					data-kind={help.kind}
					onMouseDown={(event) => event.preventDefault()}
					role="presentation"
					style={{ insetBlockStart: shown.top }}
				>
					<span style={{ flexBasis: shown.left }} />
					<div>
						{help.kind === "documents" && (
							<Documents onChoose={link(help.from)} onClose={close} view={view} words={help.words} />
						)}
						{help.kind === "insertions" && (
							<Insertions from={help.from} onChoose={write} onClose={close} view={view} words={help.words} />
						)}
						{help.kind === "table" && <TableBar here={help.here} view={view} />}
						{help.kind === "words" && <WordsBar view={view} />}
					</div>
				</div>
			)}
			<button className={styles.link} onClick={begin} type="button">
				{t("linkDocument")}
			</button>
		</div>
	);
}

/** The page's rules for styles allow CodeMirror's only in a shadow root, as Pi Roam's own editor has it. */
function shadowOf(host: HTMLElement): ShadowRoot {
	return host.shadowRoot ?? host.attachShadow({ mode: "open" });
}

/** The one stretch where `after` differs, so that the caret and the undo history stay with the rest. */
function difference(before: string, after: string) {
	const most = Math.min(before.length, after.length);
	let from = 0;
	while (from < most && before[from] === after[from]) from++;
	let kept = 0;
	while (kept < most - from && before.at(-1 - kept) === after.at(-1 - kept)) kept++;
	return { from, to: before.length - kept, insert: after.slice(from, after.length - kept) };
}

function helpIn(state: EditorState): Help | undefined {
	const { from, to, head, empty } = state.selection.main;
	if (empty) {
		const line = state.doc.lineAt(head);
		const before = state.sliceDoc(line.from, head);
		const linked = LINKED.exec(before);
		if (linked !== null) {
			const start = line.from + linked.index;
			return { kind: "documents", at: start, from: start, words: linked[1]! };
		}
		const inserted = head === line.to ? INSERTED.exec(before) : null;
		if (inserted !== null && !isInCode(selectedIn(state)))
			return { kind: "insertions", at: line.from, from: line.from, words: inserted[1]! };
	}
	const here = tableIn(state);
	if (here !== undefined) return { kind: "table", at: here.from, here };
	return state.sliceDoc(from, to).trim() === "" ? undefined : { kind: "words", at: from };
}

/** What to show, and where in `box`. A toolbar goes above its text, where it hides nothing that is being written. */
function shownIn(view: EditorView, box: HTMLElement): Shown | undefined {
	const help = view.hasFocus ? helpIn(view.state) : undefined;
	if (help === undefined) return undefined;
	const { left, top } = box.getBoundingClientRect();
	const { from, to } = view.state.selection.main;
	const above = view.coordsAtPos(help.at);
	const below = view.coordsAtPos(help.kind === "words" ? to : help.kind === "table" ? from : help.at);
	if (above === null || below === null) return undefined;
	const { offsetTop, height } = visualViewport!;
	const isBar = help.kind === "table" || help.kind === "words";
	const isTouch = matchMedia("(pointer: coarse)").matches;
	const isAbove = isBar
		? above.top > BAR_ROOM && !(help.kind === "words" && isTouch)
		: offsetTop + height - below.bottom < MENU_ROOM && above.top - offsetTop > MENU_ROOM;
	const at = isAbove ? above : below;
	return { help, left: Math.max(0, at.left - left), top: (isAbove ? at.top : at.bottom) - top, isAbove };
}
