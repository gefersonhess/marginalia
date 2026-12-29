import { Button, CopyButton, IconButton, SegmentedControl } from "@earendil-works/elanor-react";
import { type Context, mayMake } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import {
	ChatBubbleIcon,
	CloseIcon,
	ErrorLine,
	LinkIcon,
	type ThingViewProps,
	useAction,
	useMessages,
	useTargetNames,
	useWatch,
	useWorkspace,
} from "@earendil-works/pi-roam/v1/web";
import {
	type ReactNode,
	type RefObject,
	useCallback,
	useEffect,
	useLayoutEffect,
	useMemo,
	useRef,
	useState,
} from "react";
import { expect, useAwaited } from "./arrivals.ts";
import { AskBox } from "./ask.tsx";
import { LinkedFrom } from "./backlinks.tsx";
import { Composer } from "./composer.tsx";
import { DocumentKind, type Drafter } from "./contract.ts";
import { Discussion } from "./discussion.ts";
import { Editor } from "./editor.tsx";
import { arrange, NO_LAYOUT } from "./layout.ts";
import { linkTo } from "./links.ts";
import styles from "./marginalia.module.css";
import { messages } from "./messages.ts";
import { headingsOf } from "./outline.ts";
import { OutlineMenu } from "./outline-menu.tsx";
import { CLOSED, EDITING, type OnWords, type Page, PageContext, usePage, type View } from "./page.ts";
import { FixBox, PendingFixes } from "./pending.tsx";
import { type Mark, Prose } from "./prose.tsx";
import { AsItWas, RemovedThreads } from "./removed.tsx";
import { type Selected, selectedIn } from "./selection.ts";
import { SyncLine } from "./sync-line.tsx";
import { type Block, type DocumentText, documentText } from "./text.ts";
import { day, ListedThread, OpenCard, Pin } from "./thread.tsx";
import { VersionMenu } from "./version-menu.tsx";

export const DOCUMENT_READ = ["versions", "threads", "places", "comments", "sync", "waits", "drafters"] as const;

const MAKES = ["makes"] as const;
const NONE: ReadonlySet<string> = new Set();
const MARGIN_WIDTH = 960;

type Props = ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ, string | null>;

export function DocumentScreen({ workspace, thing, held, route }: Props) {
	const name = useTargetNames({ things: [thing], at: workspace }).things.get(thing)?.name ?? "";
	const { t } = useMessages(messages);
	const { versions, threads, places, comments } = held.data;
	const { comment, consult, write, read } = held.can;
	const answers = useAnswers(held);
	const waits = useMemo(() => new Set(held.data.waits.rows.map(({ subject }) => subject)), [held.data.waits]);
	const action = useAction(held);
	const place = useWorkspace(workspace, MAKES);
	const root = useRef<HTMLDivElement>(null);
	const doc = useMemo(
		() =>
			new Discussion({
				versions: versions.rows,
				threads: threads.rows,
				places: places.rows,
				comments: comments.rows,
			}),
		[versions, threads, places, comments],
	);
	const [view, setView] = useState<View>({
		...CLOSED,
		version: doc.latest,
		open: null,
		base: null,
		isUnfolded: false,
		wide: NONE,
		isDiscussing: false,
		isEditing: false,
	});
	const set = useCallback((patch: Partial<View>) => setView((now) => ({ ...now, ...patch })), []);
	const [isErrorRead, setIsErrorRead] = useState(false);
	const { version, open } = view;
	const lastSeen = open !== null && doc.place(open, version) ? doc.lastSeen(open, version).version : version;
	const texts = useTexts(read, [version, lastSeen]);
	const keepPlace = useKeptPlace(root);
	useEffect(() => {
		if (version === 0 && doc.latest > 0) set({ version: doc.latest });
	}, [version, doc.latest, set]);

	const bring = (thread: string) =>
		requestAnimationFrame(() =>
			root.current
				?.querySelector(`[data-marks~="${thread}"], [data-older~="${thread}"], [data-removed="${thread}"]`)
				?.scrollIntoView({ block: "center" }),
		);
	const openThread = (thread: string | null) =>
		set({ ...CLOSED, open: thread, base: null, isUnfolded: false, wide: NONE });
	const showThread = (thread: string) => expect({ document: thing, thread });
	const awaited = useAwaited(thing);
	const isRead = texts[doc.latest] !== undefined;
	useEffect(() => {
		if (route.value !== null) expect({ document: thing, thread: route.value });
	}, [route.value, thing]);
	useEffect(() => {
		if (awaited === null) return;
		if (view.isEditing || version !== doc.latest) set({ version: doc.latest, isEditing: false });
		else if (isRead) {
			expect(null);
			if (!doc.has(awaited)) return;
			openThread(awaited);
			bring(awaited);
		}
	});
	const run: Page["run"] = async (call, then) => {
		setIsErrorRead(false);
		const result = await action.run(call);
		if (result.kind === "done") then?.(result.value);
	};
	const page: Page = {
		t,
		workspace,
		document: thing,
		name,
		doc,
		answers,
		view,
		read,
		comment,
		consult,
		write,
		mayMake: place.kind === "ready" && mayMake(place.held.data.makes, DocumentKind),
		mayDraw: place.kind === "ready" && mayMake(place.held.data.makes, BoardKind),
		waits,
		isPending: action.pending,
		set,
		textOf: (number) => texts[number],
		run,
		go: (to) => {
			keepPlace("article [data-start]");
			const stays = open !== null && doc.place(open, to) !== undefined;
			set({ ...CLOSED, version: to, ...(stays ? {} : { open: null, base: null }) });
			if (stays) bring(open);
		},
		openThread,
		showThread,
		openLevel: (level) => set({ ...CLOSED, base: doc.comment(level) === undefined ? null : level, isUnfolded: true }),
		resolve: (level) => {
			void run(
				async (ctx) => {
					await comment?.resolve({ level }, ctx);
				},
				() => {
					set({ ...CLOSED, isUnfolded: false });
					void run(async (ctx) => {
						await consult?.requestSummary({ level }, ctx);
					});
				},
			);
		},
		wordsOf: (thread) => {
			const seen = doc.place(thread, version) ? doc.lastSeen(thread, version) : doc.lastSeen(thread, doc.latest);
			return seen.diagram ? t("theDiagram") : t("quoted", seen.quote);
		},
		nameOf: (id) => {
			const { author, question } = doc.comment(id)!;
			return author.kind === "agent" || question ? t("agent") : author.name;
		},
	};
	const text = texts[version];

	return (
		<PageContext value={page}>
			<div className={styles.view} data-marginalia ref={root}>
				{view.isEditing && write !== undefined ? (
					<Editor write={write} />
				) : (
					<>
						<Bar drafters={held.data.drafters} root={root} text={text}>
							{action.error !== undefined && !isErrorRead && (
								<Problem onClose={() => setIsErrorRead(true)} text={action.error} />
							)}
						</Bar>
						{held.data.sync !== null && <SyncLine sync={held.data.sync} write={write} />}
						{write !== undefined && <PendingFixes write={write} />}
						{version < doc.latest && <OldVersion />}
						{text === undefined ? (
							<p className={styles.hint}>{t("loading")}</p>
						) : (
							<Reading root={root} text={text} />
						)}
						{view.asking?.about === "document" && (
							<div className={styles.dock}>
								<AskBox asking={view.asking} />
							</div>
						)}
						{view.fixing !== null && write !== undefined && (
							<div className={styles.dock}>
								<FixBox key={`${view.fixing.start}:${view.fixing.end}`} on={view.fixing} write={write} />
							</div>
						)}
						<Picker root={root} />
					</>
				)}
			</div>
		</PageContext>
	);
}

function OldVersion() {
	const { t, doc, view, go } = usePage();
	const shown = doc.versions.find(({ version }) => version === view.version);
	if (shown === undefined) return null;
	return (
		<output className={styles.strip}>
			<span>{t("readingOld", shown.version, day(shown.at))}</span>
			<Button onClick={() => go(doc.latest)}>{t("openVersion", doc.latest)}</Button>
		</output>
	);
}

/** Lies over the text, so a refusal that comes or goes never moves what people read. */
function Problem({ text, onClose }: { readonly text: string; readonly onClose: () => void }) {
	const { t } = usePage();
	return (
		<div className={styles.problem}>
			<ErrorLine text={text} />
			<IconButton aria-label={t("close")} onClick={onClose}>
				<CloseIcon />
			</IconButton>
		</div>
	);
}

type BarProps = {
	readonly drafters: readonly Drafter[];
	readonly root: RefObject<HTMLDivElement | null>;
	readonly text: DocumentText | undefined;
	readonly children: ReactNode;
};

function Bar({ drafters, root, text, children }: BarProps) {
	const { t, document, name, doc, view, set, consult, write } = usePage();
	const others = drafters.filter(({ isYou }) => !isYou).map(({ name }) => name);
	const { version, isDiscussing } = view;
	const headings = useMemo(() => (text === undefined ? [] : headingsOf(text)), [text]);
	const left = doc.threadsIn(version).filter(({ id }) => !doc.isResolved(id)).length;
	return (
		<div className={styles.bar}>
			<VersionMenu />
			<SegmentedControl.Root
				aria-label={t("viewAs")}
				className={styles.views}
				density="compact"
				onValueChange={([to]) => to !== undefined && set({ isDiscussing: to === "discuss" })}
				value={[isDiscussing ? "discuss" : "read"]}
			>
				<SegmentedControl.Item value="read">{t("read")}</SegmentedControl.Item>
				<SegmentedControl.Item value="discuss">{t("discuss", left)}</SegmentedControl.Item>
			</SegmentedControl.Root>
			{others.length > 0 && <span className={styles.hint}>{t("areEditing", others)}</span>}
			{write !== undefined && version === doc.latest && (
				<Button hierarchy="tertiary" onClick={() => set(EDITING)}>
					{t(drafters.some(({ isYou }) => isYou) ? "continueDraft" : "editText")}
				</Button>
			)}
			<OutlineMenu
				headings={headings}
				onGo={({ start }) => root.current?.querySelector(`article [data-start="${start}"]`)?.scrollIntoView()}
			/>
			<CopyButton
				aria-label={t("copyDocumentLink")}
				copiedLabel={t("copied")}
				icon={<LinkIcon />}
				value={linkTo(name, { document, thread: null })}
			/>
			{consult !== undefined && (
				<Button hierarchy="secondary" onClick={() => set({ ...CLOSED, asking: { about: "document" } })}>
					{t("askAgent")}
				</Button>
			)}
			{children}
		</div>
	);
}

/**
 * The text, with a mark in the margin for each thread, or with the list of all threads beside it. Without room for both,
 * the open thread lies over the bottom of the text, and the list takes the text's place.
 */
function Reading({ text, root }: { readonly text: DocumentText; readonly root: RefObject<HTMLDivElement | null> }) {
	const { t, doc, view, set, comment, openThread } = usePage();
	const { version, open, starting, asking, fixing, isDiscussing } = view;
	const columns = useRef<HTMLDivElement>(null);
	const isWide = useIsWide(root);
	const [layout, setLayout] = useState(NO_LAYOUT);
	const threads = doc.threadsIn(version);
	const older = threads.filter(({ place }) => place.quote === null);
	const shown = starting === null ? threads.find(({ id }) => id === open)?.id : "new";
	const marks: readonly Mark[] = [
		...threads
			.filter(({ place }) => place.quote !== null)
			.map(({ id, place: { start, end } }) => {
				const look = id === open ? "open" : doc.isResolved(id) ? "resolved" : "plain";
				return { id, start, end, look } as const;
			}),
		...(starting === null ? [] : [{ id: "new", start: starting.start, end: starting.end, look: "open" } as const]),
	];

	useLayoutEffect(() => {
		const element = columns.current;
		if (element === null || isDiscussing) return;
		const place = () => {
			const next = arrange(element, shown ?? null);
			setLayout((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
		};
		place();
		const watch = new ResizeObserver(place);
		watch.observe(element);
		for (const part of element.querySelectorAll("article, [data-card]")) watch.observe(part);
		return () => watch.disconnect();
	});

	useEffect(() => {
		const words = shown && columns.current?.querySelector(`[data-marks~="${shown}"], [data-older~="${shown}"]`);
		if (words) words.scrollIntoView({ block: "nearest" });
	}, [shown]);

	const cardOf = (id: string, top?: number) => {
		if (id !== "new") {
			return (
				<AsItWas key={id} thread={id}>
					<OpenCard thread={id} {...(top !== undefined && { top })} />
				</AsItWas>
			);
		}
		return (
			<section
				className={styles.open}
				data-card="new"
				key="new"
				style={top === undefined ? undefined : { insetBlockStart: top }}
			>
				{asking?.about === "words" ? (
					<AskBox asking={asking} />
				) : (
					<Composer action={t("startThread")} heading={t("newThread")} />
				)}
			</section>
		);
	};
	const startOn = (block: Block) => {
		const on: OnWords = {
			start: block.start,
			end: block.start + block.text.length,
			words: block.kind === "diagram" ? t("theDiagram") : block.text,
		};
		set({ ...CLOSED, open: null, base: null, starting: on });
	};
	const listed = [
		...threads.map(({ id, place }) => ({ id, start: place.start })),
		...(starting === null ? [] : [{ id: "new", start: starting.start }]),
	].sort((a, b) => a.start - b.start);
	const list = (
		<ThreadList open={shown}>
			{listed.map(({ id }) => (id === shown ? cardOf(id) : <ListedThread key={id} thread={id} />))}
		</ThreadList>
	);

	if (text.blocks.length === 0) return <p className={styles.hint}>{t("emptyDocument")}</p>;
	if (isDiscussing && !isWide) return list;
	const hasDock = asking?.about === "document" || fixing !== null;
	return (
		<>
			<div
				className={styles.columns}
				data-discussing={isDiscussing || undefined}
				data-wide={isWide}
				ref={columns}
				style={isWide && !isDiscussing ? { minBlockSize: layout.height } : undefined}
			>
				<article className={styles.text}>
					{text.blocks.map((block, i) => {
						const next = text.blocks[i + 1]?.start ?? Number.POSITIVE_INFINITY;
						const olderHere = older
							.filter(({ place: { start } }) => start < next && (start >= block.start || i === 0))
							.map(({ id }) => id);
						const label = t(block.kind === "diagram" ? "commentOnDiagram" : "commentOnParagraph");
						return (
							<div
								className={styles.block}
								data-older={olderHere.join(" ") || undefined}
								key={`${version}:${block.start}`}
							>
								<Prose block={block} marks={marks} onMark={openThread} />
								{comment !== undefined && (
									<IconButton aria-label={label} onClick={() => startOn(block)} title={label}>
										<ChatBubbleIcon />
									</IconButton>
								)}
							</div>
						);
					})}
					<RemovedThreads />
					<LinkedFrom />
				</article>
				{isDiscussing ? (
					list
				) : (
					<aside aria-label={t("notesLabel")} className={styles.margin} data-margin>
						{threads.map(({ id }) => (
							<Pin isOpen={id === open} key={id} thread={id} top={layout.tops[id] ?? 0} />
						))}
						{isWide && shown !== undefined && cardOf(shown, layout.tops.card ?? 0)}
					</aside>
				)}
			</div>
			{!isWide && shown !== undefined && !hasDock && <div className={styles.dock}>{cardOf(shown)}</div>}
		</>
	);
}

/** Every thread in the order of the text. It scrolls by itself, and keeps the open one in sight. */
function ThreadList({ open, children }: { readonly open: string | undefined; readonly children: ReactNode }) {
	const { t } = usePage();
	const list = useRef<HTMLElement>(null);
	useEffect(() => {
		const card = open && list.current?.querySelector(`[data-card="${open}"]`)?.getBoundingClientRect();
		if (!card || list.current === null) return;
		const { top, bottom } = list.current.getBoundingClientRect();
		if (card.top < top || card.bottom > bottom) list.current.scrollTop += card.top - top;
	}, [open]);
	return (
		<aside aria-label={t("notesLabel")} className={styles.list} ref={list}>
			{Array.isArray(children) && children.length === 0 ? <p className={styles.hint}>{t("noThreads")}</p> : children}
		</aside>
	);
}

/** What the reader can do with the words they selected. */
function Picker({ root }: { readonly root: RefObject<HTMLDivElement | null> }) {
	const { t, doc, view, set, comment, consult, write } = usePage();
	const [selected, setSelected] = useState<Selected | undefined>(undefined);
	useEffect(() => {
		const look = () => setSelected(root.current === null ? undefined : selectedIn(root.current));
		document.addEventListener("selectionchange", look);
		return () => document.removeEventListener("selectionchange", look);
	}, [root]);
	const home = root.current?.getBoundingClientRect();
	if (selected === undefined || home === undefined || comment === undefined || view.isEditing) return null;
	const { text, rect } = selected;
	const act = (patch: Partial<View>) => () => {
		document.getSelection()?.removeAllRanges();
		set({ ...CLOSED, ...patch });
	};
	const choices: { readonly label: string; readonly onClick: () => void }[] = [];
	if (selected.kind === "words") {
		const on: OnWords = { ...selected.range, words: text };
		const start = { starting: on, open: null, base: null };
		choices.push({ label: t("comment"), onClick: act(start) });
		if (consult) choices.push({ label: t("askAgent"), onClick: act({ ...start, asking: { about: "words", on } }) });
		if (write && view.version === doc.latest)
			choices.push({ label: t("fix"), onClick: act({ fixing: selected.range, open: null, base: null }) });
	} else {
		const { comment: id } = selected;
		const { level, thread } = doc.comment(id)!;
		if (doc.removedIn(thread) !== undefined) return null;
		const base = level === thread ? null : level;
		choices.push(
			{ label: t("reply"), onClick: act({ base, writing: { level, replyTo: id, quote: text } }) },
			{ label: t("sideThread"), onClick: act({ base: id, writing: { level: id, quote: text } }) },
		);
		const asking = {
			about: "level",
			level,
			quote: text,
			...(doc.inside(id).length > 0 ? {} : { side: id }),
		} as const;
		if (consult) choices.push({ label: t("askAgent"), onClick: act({ base, asking }) });
	}
	const middle = Math.min(Math.max(rect.left - home.left + rect.width / 2, 130), home.width - 130);
	return (
		<div
			className={styles.picker}
			onMouseDown={(event) => event.preventDefault()}
			role="toolbar"
			style={{ insetInlineStart: middle, insetBlockStart: rect.top - home.top }}
		>
			{choices.map(({ label, onClick }) => (
				<button key={label} onClick={onClick} type="button">
					{label}
				</button>
			))}
		</div>
	);
}

type Held = ThingViewProps<typeof DocumentKind, typeof DOCUMENT_READ>["held"];

function useAnswers(held: Held) {
	return useWatch(held.can.consult?.answers)?.rows ?? [];
}

/** The texts of `versions`, each read once: a version never changes. */
function useTexts(read: Held["can"]["read"], versions: readonly number[]): Readonly<Record<number, DocumentText>> {
	const [texts, setTexts] = useState<Readonly<Record<number, DocumentText>>>({});
	const { overlap } = useAction(read);
	const asked = useRef(new Set<number>());
	useEffect(() => {
		for (const version of versions) {
			if (read === undefined || version === 0 || asked.current.has(version)) continue;
			asked.current.add(version);
			void overlap((ctx: Context) => read.source({ version }, ctx)).then((result) => {
				if (result.kind === "done") setTexts((now) => ({ ...now, [version]: documentText(result.value.markdown) }));
				else asked.current.delete(version);
			});
		}
	});
	return texts;
}

function useIsWide(root: RefObject<HTMLElement | null>): boolean {
	const [isWide, setIsWide] = useState(false);
	useLayoutEffect(() => {
		const element = root.current;
		if (element === null) return;
		const measure = () => setIsWide(element.clientWidth >= MARGIN_WIDTH);
		measure();
		const watch = new ResizeObserver(measure);
		watch.observe(element);
		return () => watch.disconnect();
	}, [root]);
	return isWide;
}

/** Keeps what the reader looks at where it is while what is above it grows or goes. */
function useKeptPlace(root: RefObject<HTMLElement | null>): (selector: string) => void {
	const kept = useRef<{ readonly selector: string; readonly text: string; readonly top: number } | undefined>(
		undefined,
	);
	useLayoutEffect(() => {
		const { current } = kept;
		if (current === undefined || root.current === null) return;
		const { selector, text, top } = current;
		const now = [...root.current.querySelectorAll(selector)].find((element) => element.textContent === text);
		if (now === undefined) return;
		kept.current = undefined;
		scrollerOf(root.current)?.scrollBy(0, now.getBoundingClientRect().top - top);
	});
	return (selector) => {
		if (root.current === null) return;
		const top = scrollerOf(root.current)?.getBoundingClientRect().top ?? 0;
		const element = [...root.current.querySelectorAll(selector)].find(
			(each) => each.getBoundingClientRect().bottom > top,
		);
		if (element === undefined) return;
		kept.current = { selector, text: element.textContent, top: element.getBoundingClientRect().top };
	};
}

function scrollerOf(element: Element): Element | undefined {
	for (let parent = element.parentElement; parent !== null; parent = parent.parentElement) {
		if (/auto|scroll/.test(getComputedStyle(parent).overflowY)) return parent;
	}
	return undefined;
}
