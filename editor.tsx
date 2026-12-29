import { EditorView } from "@codemirror/view";
import { Button, IconButton } from "@earendil-works/elanor-react";
import { ErrorLine, SearchIcon, useAction, useNarrowViewport } from "@earendil-works/pi-roam/v1/web";
import { useCallback, useDeferredValue, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { Version } from "./contract.ts";
import { type FieldView, FieldViews } from "./field-views.tsx";
import { FindBar, type Finding, findingIn } from "./find-bar.tsx";
import styles from "./marginalia.module.css";
import { MarkdownField } from "./markdown-field.tsx";
import { caretIn, merge, type Piece } from "./merge.ts";
import { type Heading, headingsOf, sectionMoved } from "./outline.ts";
import { OutlineMenu } from "./outline-menu.tsx";
import { usePage, type Write } from "./page.ts";
import { Prose } from "./prose.tsx";
import { Publish } from "./publish.tsx";
import { documentText } from "./text.ts";
import { apply } from "./writing.ts";

const SAVE_AFTER = 500;
/** How far below the top of the page a heading stops, so that the bar there doesn't cover it. */
const BELOW_BAR = 140;

type Base = { readonly version: number; readonly markdown: string };
type Clash = { readonly pieces: readonly Piece[]; readonly next: Base };

/** The reader's own draft of the next version. It is kept as they type, and takes in what others publish meanwhile. */
export function Editor({ write }: { readonly write: Write }) {
	const { t, doc, set } = usePage();
	const { latest } = doc;
	const [base, setBase] = useState<Base | undefined>(undefined);
	const [source, setSource] = useState("");
	const [saved, setSaved] = useState("");
	const [clash, setClash] = useState<Clash | undefined>(undefined);
	const [takenIn, setTakenIn] = useState<Version | undefined>(undefined);
	const [step, setStep] = useState<"writing" | "publishing" | "discarding">("writing");
	const field = useRef<EditorView>(null);
	const preview = useRef<HTMLElement>(null);
	const isNarrow = useNarrowViewport();
	const [fieldView, setFieldView] = useState<FieldView>(isNarrow ? "write" : "both");
	const [finding, setFinding] = useState<Finding | null>(null);
	const typed = useRef<string | undefined>(undefined);
	const caret = useRef<number | undefined>(undefined);
	const { error, overlap } = useAction(write);
	const isUnsaved = source !== saved;

	useEffect(() => {
		void overlap(async (ctx) => {
			const kept = await write.draft({}, ctx);
			const from = await write.source(kept === null ? {} : { version: kept.base }, ctx);
			return { from, markdown: kept?.markdown ?? from.markdown };
		}).then((result) => {
			// A second read must not write over what was typed since the first.
			if (result.kind !== "done" || typed.current !== undefined) return;
			const { from, markdown } = result.value;
			typed.current = markdown;
			setSource(markdown);
			setSaved(markdown);
			setBase(from);
		});
	}, [write, overlap]);

	const save = useCallback(async () => {
		if (base === undefined) return false;
		const draft = { base: base.version, markdown: source };
		const result = await overlap((ctx) => write.saveDraft(draft, ctx));
		if (result.kind === "done") setSaved(draft.markdown);
		return result.kind === "done";
	}, [base, source, write, overlap]);
	useEffect(() => {
		if (!isUnsaved) return;
		const timer = setTimeout(save, SAVE_AFTER);
		const warn = (event: BeforeUnloadEvent) => event.preventDefault();
		addEventListener("beforeunload", warn);
		return () => {
			clearTimeout(timer);
			removeEventListener("beforeunload", warn);
		};
	}, [isUnsaved, save]);

	const change = (text: string) => {
		typed.current = text;
		setSource(text);
	};
	const settle = ({ pieces, next }: Clash) => {
		if (pieces.some(({ text }) => text === undefined)) {
			setClash({ pieces, next });
			setFinding(null);
			return;
		}
		if (field.current?.hasFocus) caret.current = caretIn(pieces, field.current.state.selection.main.head);
		setClash(undefined);
		setBase(next);
		change(pieces.map(({ text }) => text).join(""));
		setStep("writing");
	};
	const settleLater = useRef(settle);
	useEffect(() => {
		settleLater.current = settle;
	});
	useEffect(() => {
		if (base === undefined || clash !== undefined || latest <= base.version) return;
		let isLate = false;
		void overlap((ctx) => write.source({ version: latest }, ctx)).then((result) => {
			if (isLate || result.kind !== "done") return;
			const next = result.value;
			setTakenIn(doc.versions.at(-1));
			settleLater.current({ pieces: merge(base.markdown, typed.current ?? base.markdown, next.markdown), next });
		});
		return () => {
			isLate = true;
		};
	}, [base, clash, latest, doc, write, overlap]);
	useLayoutEffect(() => {
		if (caret.current === undefined) return;
		field.current?.dispatch({ selection: { anchor: caret.current } });
		caret.current = undefined;
	});

	const draft = useDeferredValue(source);
	const text = useMemo(() => documentText(draft), [draft]);
	const headings = useMemo(() => headingsOf(text), [text]);
	const find = (view: EditorView) => setFinding(findingIn(view));
	const look = (to: FieldView) => {
		setFieldView(to);
		if (to === "read") setFinding(null);
	};
	const go = ({ at, start }: Heading) => {
		if (fieldView === "read") {
			preview.current?.querySelector(`[data-start="${start}"]`)?.scrollIntoView();
			return;
		}
		field.current?.focus();
		field.current?.dispatch({
			selection: { anchor: at },
			effects: EditorView.scrollIntoView(at, { y: "start", yMargin: BELOW_BAR }),
		});
	};
	const move = (index: number, by: -1 | 1) => {
		const view = field.current;
		const edit = view === null ? undefined : sectionMoved(view.state.doc.toString(), index, by);
		if (view === null || edit === undefined) return undefined;
		apply(view, edit);
		return edit.select[0];
	};
	const close = () => set({ isEditing: false, asking: null, version: latest });
	if (base === undefined) return <p className={styles.hint}>{error ?? t("loading")}</p>;
	if (clash !== undefined) return <Clashes clash={clash} onSettle={settle} />;
	const isChanged = source !== base.markdown;
	if (step === "publishing" && base.version === latest)
		return <Publish base={base.markdown} draft={source} onBack={() => setStep("writing")} write={write} />;
	return (
		<>
			<div className={styles.bar}>
				<strong className={styles.current}>{t("yourDraftOf", latest + 1)}</strong>
				<OutlineMenu headings={headings} onGo={go} onMove={move} />
				{fieldView !== "read" && (
					<IconButton
						aria-label={t("findAndReplace")}
						onClick={() => field.current && find(field.current)}
						title={t("findAndReplace")}
					>
						<SearchIcon />
					</IconButton>
				)}
				{step === "discarding" ? (
					<>
						<span>{t("discardQuestion")}</span>
						<Button
							onClick={async () => {
								if ((await overlap((ctx) => write.dropDraft({}, ctx))).kind === "done") close();
							}}
							semantic="negative"
						>
							{t("discard")}
						</Button>
						<Button hierarchy="tertiary" onClick={() => setStep("writing")}>
							{t("keepEditing")}
						</Button>
					</>
				) : (
					<>
						{isChanged && <span className={styles.hint}>{t(isUnsaved ? "savingDraft" : "draftSaved")}</span>}
						<Button
							onClick={async () => {
								if (isUnsaved && !(await save())) return;
								setFinding(null);
								setStep("publishing");
							}}
						>
							{t("publishNext")}
						</Button>
						{isChanged && (
							<Button hierarchy="tertiary" onClick={() => setStep("discarding")}>
								{t("discard")}
							</Button>
						)}
						<Button
							hierarchy="tertiary"
							onClick={async () => {
								if (!isUnsaved || (await save())) close();
							}}
						>
							{t("close")}
						</Button>
					</>
				)}
				{finding !== null && <FindBar finding={finding} onClose={() => setFinding(null)} />}
			</div>
			<ErrorLine text={error} />
			{takenIn !== undefined && (
				<output className={styles.warning}>
					{t("takenIn", takenIn.author.kind === "agent" ? t("agent") : takenIn.author.name, takenIn.version)}
				</output>
			)}
			<FieldViews place="draft" onChange={look} value={fieldView} />
			<div className={styles.panes} data-view={fieldView}>
				<div className={styles.page} hidden={fieldView === "read"}>
					<MarkdownField
						autoFocus
						label={t("markdown")}
						onChange={change}
						onFind={find}
						value={source}
						view={field}
					/>
				</div>
				<article aria-label={t("preview")} className={styles.text} hidden={fieldView === "write"} ref={preview}>
					{text.blocks.map((block) => (
						<Prose block={block} key={block.start} />
					))}
				</article>
			</div>
		</>
	);
}

const together = (theirs: string, mine: string) => `${theirs}${(theirs + mine).includes("\n") ? "\n\n" : " "}${mine}`;

type ClashesProps = { readonly clash: Clash; readonly onSettle: (clash: Clash) => void };

/** The passages that the reader and someone else both changed, one choice each. */
function Clashes({ clash: { pieces, next }, onSettle }: ClashesProps) {
	const { t, doc } = usePage();
	const author = doc.versions.find(({ version }) => version === next.version)?.author;
	const name = author === undefined || author.kind === "agent" ? t("agent") : author.name;
	const choose = (chosen: number, text: string) =>
		onSettle({ pieces: pieces.map((piece, i) => (i === chosen ? { ...piece, text } : piece)), next });
	return (
		<section aria-label={t("bothChanged", name, next.version)} className={styles.settings}>
			<div className={styles.bar}>
				<strong>{t("bothChanged", name, next.version)}</strong>
			</div>
			{pieces.map(({ mine, theirs, text }, i) =>
				text !== undefined ? null : (
					// biome-ignore lint/suspicious/noArrayIndexKey: a piece is its place in the text
					<div className={styles.clash} key={i}>
						<small className={styles.hint}>{t("yours")}</small>
						<code className={styles.call}>{mine || t("nothing")}</code>
						<small className={styles.hint}>{t("theirs", name)}</small>
						<code className={styles.call}>{theirs || t("nothing")}</code>
						<div className={styles.acts}>
							<Button hierarchy="secondary" onClick={() => choose(i, mine)}>
								{t("keepYours")}
							</Button>
							<Button hierarchy="secondary" onClick={() => choose(i, theirs)}>
								{t("takeTheirs")}
							</Button>
							<Button hierarchy="tertiary" onClick={() => choose(i, together(theirs, mine))}>
								{t("keepBoth")}
							</Button>
						</div>
					</div>
				),
			)}
		</section>
	);
}
