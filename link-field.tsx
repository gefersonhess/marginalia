import { TextArea } from "@earendil-works/elanor-react";
import { PI_WORKSPACE } from "@earendil-works/pi-roam/v1";
import { useAction, useSelection, useTargetNames } from "@earendil-works/pi-roam/v1/web";
import {
	type ClipboardEvent,
	type ComponentProps,
	type KeyboardEvent as ReactKeyboardEvent,
	type RefObject,
	useEffect,
	useId,
	useLayoutEffect,
	useRef,
	useState,
} from "react";
import { AllDocuments } from "./contract.ts";
import { linkTo } from "./links.ts";
import styles from "./marginalia.module.css";
import { usePage } from "./page.ts";
import { type Edit, pasted, pressed, type Selected } from "./typing.ts";

const isApple = /Mac|iP(hone|ad|od)/.test(navigator.platform);
const SHOWN = 8;
/** What is typed after `[[`, up to the caret. */
const ASKED = /\[\[([^[\]\n]*)$/;

type Asked = { readonly start: number; readonly words: string; readonly left: number; readonly top: number };

type Props = Omit<ComponentProps<typeof TextArea>, "ref" | "value" | "onChange" | "onValueChange"> & {
	readonly field: RefObject<HTMLTextAreaElement | null>;
	readonly value: string;
	readonly onChange: (value: string) => void;
};

/** A field for Markdown that helps to type it: lists, marks and links (`typing.ts`), and `[[` to find a document. */
export function LinkField({ field, value, onChange, onKeyDown, ...props }: Props) {
	const { t } = usePage();
	const [asked, setAsked] = useState<Asked | undefined>(undefined);
	const caret = useRef<number | undefined>(undefined);
	const look = () => setAsked(field.current === null ? undefined : askedIn(field.current));
	useLayoutEffect(() => {
		if (caret.current === undefined || field.current === null) return;
		field.current.focus();
		field.current.setSelectionRange(caret.current, caret.current);
		caret.current = undefined;
		setAsked(askedIn(field.current));
	});
	const write = (start: number, end: number, text: string) => {
		caret.current = start + text.length;
		onChange(value.slice(0, start) + text + value.slice(end));
	};
	const begin = () => {
		const { selectionStart, selectionEnd } = field.current!;
		write(selectionStart, selectionEnd, "[[");
	};
	const press = (event: ReactKeyboardEvent<HTMLTextAreaElement>) => {
		onKeyDown?.(event);
		const { key, metaKey, ctrlKey, altKey, shiftKey: shift } = event;
		if (event.defaultPrevented || event.nativeEvent.isComposing || altKey) return;
		const isCommand = isApple ? metaKey : ctrlKey;
		if (!isCommand && (metaKey || ctrlKey)) return;
		if (edited(event.currentTarget, (selected) => pressed(selected, { key, isCommand, shift })))
			event.preventDefault();
	};
	const paste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
		const clipboard = event.clipboardData.getData("text/plain");
		if (edited(event.currentTarget, (selected) => pasted(selected, clipboard))) event.preventDefault();
	};
	const choose = (link: string) => {
		const end = field.current!.selectionStart;
		write(asked!.start, value.startsWith("]]", end) ? end + 2 : end, link);
	};
	return (
		<div className={styles.linkField}>
			<TextArea
				{...props}
				onBlur={() => setAsked(undefined)}
				onKeyDown={press}
				onPaste={paste}
				onSelect={look}
				onValueChange={onChange}
				ref={field}
				value={value}
			/>
			{asked !== undefined && (
				<Documents asked={asked} field={field} onChoose={choose} onClose={() => setAsked(undefined)} />
			)}
			<button className={styles.link} onClick={begin} type="button">
				{t("linkDocument")}
			</button>
		</div>
	);
}

/** `execCommand` is the only way to change a field that the browser's own undo can take back. */
function edited(field: HTMLTextAreaElement, change: (selected: Selected) => Edit | undefined): boolean {
	const { value: text, selectionStart: start, selectionEnd: end } = field;
	const edit = change({ text, start, end });
	if (edit === undefined) return false;
	field.setSelectionRange(edit.start, edit.end);
	if (edit.text === "") document.execCommand("delete");
	else document.execCommand("insertText", false, edit.text);
	field.setSelectionRange(...edit.select);
	return true;
}

type DocumentsProps = {
	readonly asked: Asked;
	readonly field: RefObject<HTMLTextAreaElement | null>;
	readonly onChoose: (link: string) => void;
	readonly onClose: () => void;
};

/** The documents that fit what was typed. The field keeps the focus, and its arrow keys and Enter choose here. */
function Documents({ asked: { words, left, top }, field, onChoose, onClose }: DocumentsProps) {
	const { t, document: here } = usePage();
	const id = useId();
	const documents = useReadable();
	const [at, setAt] = useState(0);
	const sought = words.trim().toLowerCase();
	const found = documents.rows
		.filter(({ row, name }) => row !== here && name.toLowerCase().includes(sought))
		.sort((a, b) => Number(b.name.toLowerCase().startsWith(sought)) - Number(a.name.toLowerCase().startsWith(sought)))
		.slice(0, SHOWN);
	const places = useTargetNames({ workspaces: found.map(({ parent }) => parent) });
	const current = Math.min(at, found.length - 1);
	const choose = (index: number) => {
		const { row, name } = found[index]!;
		onChoose(linkTo(name, { document: row, thread: null }));
	};
	const press = (event: KeyboardEvent) => {
		if (event.metaKey || event.ctrlKey || event.isComposing) return;
		const { key } = event;
		if (key === "Escape") onClose();
		else if (found.length === 0) return;
		else if (key === "ArrowDown") setAt((current + 1) % found.length);
		else if (key === "ArrowUp") setAt((current + found.length - 1) % found.length);
		else if (key === "Enter") choose(current);
		else return;
		event.preventDefault();
		event.stopPropagation();
	};
	const pressLater = useRef(press);
	useEffect(() => {
		pressLater.current = press;
	});
	useEffect(() => {
		const element = field.current;
		const pressed = (event: KeyboardEvent) => pressLater.current(event);
		element?.addEventListener("keydown", pressed);
		return () => element?.removeEventListener("keydown", pressed);
	}, [field]);
	useEffect(() => {
		field.current?.setAttribute("aria-activedescendant", `${id}-${current}`);
		return () => field.current?.removeAttribute("aria-activedescendant");
	}, [field, id, current]);
	return (
		<div
			className={styles.documents}
			style={{ insetInlineStart: `max(0px, min(${left}px, 100% - 22rem))`, insetBlockStart: top }}
		>
			{found.length === 0 && (
				<p className={styles.hint}>{t(documents.isLoading ? "loadingDocuments" : "noDocuments")}</p>
			)}
			<div aria-label={t("documents")} role="listbox">
				{found.map(({ row, name, parent }, i) => (
					// biome-ignore lint/a11y/useKeyWithClickEvents: the field takes the keys
					<div
						aria-selected={i === current}
						id={`${id}-${i}`}
						key={row}
						onClick={() => choose(i)}
						onMouseDown={(event) => event.preventDefault()}
						role="option"
						tabIndex={-1}
					>
						<span className={styles.cut}>{name}</span>
						<small className={styles.cut}>{places.workspaces.get(parent)?.name}</small>
					</div>
				))}
			</div>
		</div>
	);
}

/** Every document the reader may open. Someone who has no role in the whole Pi gets those of this place. */
function useReadable() {
	const { workspace } = usePage();
	const everywhere = useSelection(AllDocuments, { workspace: PI_WORKSPACE });
	const here = useSelection(AllDocuments, { workspace });
	const { run, pending } = useAction();
	const list = everywhere.kind === "ready" || everywhere.kind === "loading" ? everywhere : here;
	const more = list.kind === "ready" && list.moreAfter && !pending ? list.more : undefined;
	useEffect(() => {
		if (more !== undefined) void run((ctx) => more(ctx));
	}, [more, run]);
	return { rows: list.kind === "ready" ? list.rows : [], isLoading: list.kind === "loading" || pending };
}

function askedIn(field: HTMLTextAreaElement): Asked | undefined {
	const { value, selectionStart: caret, selectionEnd } = field;
	const found = caret === selectionEnd ? ASKED.exec(value.slice(0, caret)) : null;
	if (found === null) return undefined;
	return { start: found.index, words: found[1]!, ...placeAt(field, found.index) };
}

/** Under the character at `index`. A text area doesn't tell where its text is, so a copy of it is measured. */
function placeAt(field: HTMLTextAreaElement, index: number): { readonly left: number; readonly top: number } {
	const copy = document.createElement("div");
	const { font, letterSpacing, padding, border, lineHeight, tabSize } = getComputedStyle(field);
	Object.assign(copy.style, { font, letterSpacing, padding, border, lineHeight, tabSize });
	Object.assign(copy.style, { position: "absolute", visibility: "hidden", boxSizing: "border-box" });
	Object.assign(copy.style, {
		whiteSpace: "pre-wrap",
		overflowWrap: "break-word",
		inlineSize: `${field.offsetWidth}px`,
	});
	const end = document.createElement("span");
	end.textContent = "[[";
	copy.append(field.value.slice(0, index), end);
	document.body.append(copy);
	const { offsetLeft: left, offsetTop, offsetHeight } = end;
	copy.remove();
	return { left, top: offsetTop + offsetHeight - field.scrollTop };
}
