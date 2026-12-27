import { Button, CopyButton, IconButton } from "@earendil-works/elanor-react";
import { type Context, mayMake } from "@earendil-works/pi-roam/v1";
import { BoardKind } from "@earendil-works/pi-roam/v1/canvas";
import {
	AddIcon,
	ChatBubbleIcon,
	CloseIcon,
	ErrorLine,
	ExpandLessIcon,
	ExpandMoreIcon,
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
import { type OnWords, type Page, PageContext, usePage, type View } from "./page.ts";
import { FixBox, PendingFixes } from "./pending.tsx";
import { type Mark, Prose } from "./prose.tsx";
import { AsItWas, RemovedThreads } from "./removed.tsx";
import { type Selected, selectedIn } from "./selection.ts";
import { SummaryBox } from "./summary.tsx";
import { SyncLine } from "./sync-line.tsx";
import { type Block, type DocumentText, documentText } from "./text.ts";
import { ClosedCard, changesOf, day, OpenCard } from "./thread.tsx";
import { VersionMenu } from "./version-menu.tsx";

export const DOCUMENT_READ = ["versions", "threads", "places", "comments", "sync", "waits", "drafters"] as const;

const MAKES = ["makes"] as const;
const NONE: ReadonlySet<string> = new Set();
const MARGIN_WIDTH = 860;
const DEEPEST = 3;

const CLOSED = { starting: null, fixing: null, writing: null, asking: null, summarizing: null } as const;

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
		sides: NONE,
		wide: NONE,
		isAllOpen: false,
		hasSummaries: true,
		hasComments: true,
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
				?.querySelector(`[data-marks~="${thread}"], [data-removed="${thread}"]`)
				?.scrollIntoView({ block: "center" }),
		);
	const openThread = (thread: string | null) => {
		set({ ...CLOSED, open: thread, base: null, isAllOpen: false, sides: NONE, wide: NONE, hasComments: true });
	};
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
	const isTooDeep = (id: string) => {
		const above = doc.levels(id);
		return (view.base === null ? above.length - 1 : above.indexOf(view.base)) > DEEPEST;
	};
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
		openSide: (id) => {
			if (isTooDeep(id)) {
				set({ base: id });
				return;
			}
			keepPlace(`[data-comment="${id}"]`);
			const beside = new Set(doc.inside(doc.comment(id)!.level).map((row) => row.comment));
			const others = [...view.sides].filter((side) => view.isAllOpen || !beside.has(side));
			set({ sides: new Set([...others, id]) });
		},
		closeSide: (id) => {
			keepPlace(`[data-comment="${id}"]`);
			set({ ...CLOSED, sides: new Set([...view.sides].filter((side) => side !== id)) });
		},
		isTooDeep,
		resolve: (level) => {
			const isThread = doc.comment(level) === undefined;
			const isInText = isThread && doc.place(level, version)?.quote !== null;
			void run(
				async (ctx) => {
					await comment?.resolve({ level }, ctx);
				},
				() => {
					const isInBase = view.base !== null && doc.levels(view.base).includes(level);
					const sides = new Set([...view.sides].filter((side) => side !== level));
					set({ ...CLOSED, sides, hasSummaries: true, ...(isInBase ? { base: null } : {}) });
					if (isInText) openThread(null);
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
						<Bar bring={bring} drafters={held.data.drafters}>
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
	readonly bring: (thread: string) => void;
	readonly drafters: readonly Drafter[];
	readonly children: ReactNode;
};

function Bar({ bring, drafters, children }: BarProps) {
	const { t, document, name, doc, view, set, consult, write, openThread } = usePage();
	const others = drafters.filter(({ isYou }) => !isYou).map(({ name }) => name);
	const { version, open, hasSummaries, hasComments } = view;
	const stops = doc.threadsIn(version).filter(({ place }) => place.quote !== null);
	const here = stops.findIndex(({ id }) => id === open);
	const resolved = stops.filter(({ id }) => doc.isResolved(id)).length;
	const step = (by: number) => {
		const from = here < 0 && by < 0 ? 0 : here;
		const next = stops.at((from + by) % stops.length);
		if (next === undefined) return;
		openThread(next.id);
		bring(next.id);
	};
	return (
		<div className={styles.bar}>
			<VersionMenu />
			<div className={styles.step}>
				<IconButton aria-label={t("previousThread")} disabled={stops.length === 0} onClick={() => step(-1)}>
					<ExpandLessIcon />
				</IconButton>
				<span>{here < 0 ? t("threads", stops.length) : t("threadOf", here + 1, stops.length)}</span>
				<IconButton aria-label={t("nextThread")} disabled={stops.length === 0} onClick={() => step(1)}>
					<ExpandMoreIcon />
				</IconButton>
			</div>
			{resolved > 0 && (
				<button className={styles.quiet} onClick={() => set({ hasSummaries: !hasSummaries })} type="button">
					{t(hasSummaries ? "hideSummaries" : "showSummaries", resolved)}
				</button>
			)}
			<button className={styles.quiet} onClick={() => set({ hasComments: !hasComments })} type="button">
				{t(hasComments ? "hideComments" : "showComments")}
			</button>
			{others.length > 0 && <span className={styles.hint}>{t("areEditing", others)}</span>}
			{write !== undefined && version === doc.latest && (
				<Button hierarchy="tertiary" onClick={() => set({ ...CLOSED, open: null, base: null, isEditing: true })}>
					{t(drafters.some(({ isYou }) => isYou) ? "continueDraft" : "editText")}
				</Button>
			)}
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

/** The text with its threads: beside it when there is room, else each under its paragraph. */
function Reading({ text, root }: { readonly text: DocumentText; readonly root: RefObject<HTMLDivElement | null> }) {
	const page = usePage();
	const { t, doc, view, set, comment, openThread } = page;
	const { version, open, starting, asking, hasComments, hasSummaries } = view;
	const columns = useRef<HTMLDivElement>(null);
	const isWide = useIsWide(root);
	const [layout, setLayout] = useState(NO_LAYOUT);
	const threads = doc.threadsIn(version).map(({ id, place }) => ({ id, place, isHere: place.quote !== null }));
	const here = threads.filter(({ isHere }) => isHere);
	const older = threads.filter(({ isHere }) => !isHere);
	const cards = [
		...threads.filter(({ id, isHere }) => id === open || (isHere && !doc.isResolved(id))),
		...(starting === null ? [] : [{ id: "new", place: { start: starting.start } }]),
	].sort((a, b) => a.place.start - b.place.start);
	const marks: readonly Mark[] = hasComments
		? [
				...here.map(({ id, place: { start, end } }) => {
					const look = id === open ? "open" : doc.isResolved(id) ? "resolved" : "plain";
					return { id, start, end, look } as const;
				}),
				...(starting === null
					? []
					: [{ id: "new", start: starting.start, end: starting.end, look: "open" } as const]),
			]
		: [];

	useLayoutEffect(() => {
		const element = columns.current;
		if (element === null || !isWide || !hasComments) return;
		const place = () => {
			const next = arrange(element, starting === null ? open : "new", {
				isTall: () => false,
				isLabeled: (id) => id !== "new" && changesOf(id, page).length > 0,
			});
			setLayout((now) => (JSON.stringify(now) === JSON.stringify(next) ? now : next));
		};
		place();
		const watch = new ResizeObserver(place);
		watch.observe(element);
		for (const part of element.querySelectorAll("article, [data-card]")) watch.observe(part);
		return () => watch.disconnect();
	});

	const cardOf = (id: string, isBeside: boolean) => {
		const note = isBeside ? (layout.notes[id] ?? { top: 0 }) : undefined;
		if (id === "new") {
			return (
				<section className={styles.open} data-card="new" key="new" style={note && { insetBlockStart: note.top }}>
					{asking?.about === "words" ? (
						<AskBox asking={asking} />
					) : (
						<Composer action={t("startThread")} heading={t("newThread")} />
					)}
				</section>
			);
		}
		const Card = id === open ? OpenCard : ClosedCard;
		return (
			<AsItWas key={id} thread={id}>
				<Card thread={id} {...(note && { note })} />
			</AsItWas>
		);
	};
	const startOn = (block: Block) => {
		const on: OnWords = {
			start: block.start,
			end: block.start + block.text.length,
			words: block.kind === "diagram" ? t("theDiagram") : block.text,
		};
		set({ ...CLOSED, open: null, base: null, starting: on, hasComments: true });
	};

	if (text.blocks.length === 0) return <p className={styles.hint}>{t("emptyDocument")}</p>;
	return (
		<div
			className={styles.columns}
			data-wide={isWide && hasComments}
			ref={columns}
			style={isWide && hasComments ? { minBlockSize: layout.height } : undefined}
		>
			{isWide && hasComments && (
				<svg aria-hidden="true" className={styles.lines}>
					<path d={layout.quiet} />
					<path d={layout.strong} data-strong />
				</svg>
			)}
			<article className={styles.text}>
				{text.blocks.map((block, i) => {
					const next = text.blocks[i + 1]?.start ?? Number.POSITIVE_INFINITY;
					const isIn = ({ place: { start } }: { readonly place: { readonly start: number } }) =>
						start < next && (start >= block.start || i === 0);
					const label = t(block.kind === "diagram" ? "commentOnDiagram" : "commentOnParagraph");
					return (
						<div className={styles.block} key={`${version}:${block.start}`}>
							<Prose block={block} marks={marks} onMark={openThread} />
							{comment !== undefined && (
								<IconButton aria-label={label} onClick={() => startOn(block)} title={label}>
									<ChatBubbleIcon />
								</IconButton>
							)}
							{hasComments && (
								<div className={styles.under}>
									{hasSummaries &&
										here
											.filter((thread) => doc.isResolved(thread.id) && isIn(thread))
											.map(({ id }) => (
												<AsItWas key={id} thread={id}>
													<Settled thread={id} />
												</AsItWas>
											))}
									<Older threads={older.filter(isIn).map(({ id }) => id)} />
									{!isWide && cards.filter(isIn).map(({ id }) => cardOf(id, false))}
								</div>
							)}
						</div>
					);
				})}
				{hasComments && <RemovedThreads />}
				<LinkedFrom />
			</article>
			{isWide && hasComments && (
				<aside aria-label={t("notesLabel")} className={styles.margin} data-margin>
					{cards.map(({ id }) => cardOf(id, true))}
				</aside>
			)}
		</div>
	);
}

function Settled({ thread }: { readonly thread: string }) {
	const { t, doc, view, openThread, wordsOf } = usePage();
	const isOpen = view.open === thread;
	return (
		<SummaryBox level={thread} title={t("resolvedSummaryOf", wordsOf(thread))}>
			<button
				aria-expanded={isOpen}
				className={styles.fold}
				onClick={() => openThread(isOpen ? null : thread)}
				type="button"
			>
				<ExpandMoreIcon aria-hidden />
				{t("comments", doc.count(thread))}
			</button>
		</SummaryBox>
	);
}

/** Threads whose words a later version replaced, at the text closest to where they were. */
function Older({ threads }: { readonly threads: readonly string[] }) {
	const { t, doc, view, openThread, wordsOf } = usePage();
	const [isUnfolded, setIsUnfolded] = useState(false);
	if (threads.length === 0) return null;
	const isGroup = threads.length > 1;
	const isOpen = !isGroup || isUnfolded || threads.some((id) => id === view.open);
	return (
		<div className={styles.older}>
			{isGroup && (
				<button aria-expanded={isOpen} onClick={() => setIsUnfolded(!isOpen)} type="button">
					<AddIcon aria-hidden />
					{t("olderThreads", threads.length)}
				</button>
			)}
			{isOpen &&
				threads.map((id) => {
					const count = t("comments", doc.count(id));
					return (
						<button
							aria-expanded={view.open === id}
							data-marks={id}
							key={id}
							onClick={() => openThread(view.open === id ? null : id)}
							type="button"
						>
							<ExpandMoreIcon aria-hidden />
							<span className={styles.cut}>
								{t("threadOnOlder", wordsOf(id), doc.lastSeen(id, view.version).version + 1)}
							</span>
							<span>{doc.isResolved(id) ? t("resolvedCount", count) : count}</span>
						</button>
					);
				})}
		</div>
	);
}

/** What the reader can do with the words they selected. */
function Picker({ root }: { readonly root: RefObject<HTMLDivElement | null> }) {
	const { t, doc, view, set, comment, consult, write, openSide, isTooDeep } = usePage();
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
		const start = { starting: on, open: null, base: null, hasComments: true };
		choices.push({ label: t("comment"), onClick: act(start) });
		if (consult) choices.push({ label: t("askAgent"), onClick: act({ ...start, asking: { about: "words", on } }) });
		if (write && view.version === doc.latest)
			choices.push({ label: t("fix"), onClick: act({ fixing: selected.range, open: null, base: null }) });
	} else {
		const { comment: id } = selected;
		const { level, thread } = doc.comment(id)!;
		if (doc.removedIn(thread) !== undefined) return null;
		const side = act({ writing: { level: id, quote: text }, sides: new Set(view.sides).add(id) });
		const startSide = () => {
			side();
			if (isTooDeep(id)) openSide(id);
		};
		choices.push(
			{ label: t("reply"), onClick: act({ writing: { level, replyTo: id, quote: text } }) },
			{ label: t("sideThread"), onClick: startSide },
		);
		const asking = {
			about: "level",
			level,
			quote: text,
			...(doc.inside(id).length > 0 ? {} : { side: id }),
		} as const;
		if (consult) choices.push({ label: t("askAgent"), onClick: act({ asking }) });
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
